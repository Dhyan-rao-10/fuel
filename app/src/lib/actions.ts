import {
  alive, db, getSetting, newId, restoreDeleted, save, saveMany, setSetting, SETTING, softDelete,
  type Checkin, type Favorite, type Food, type LogEntry, type Meal, type SavedMeal, type SyncedTable, type WeightEntry,
} from '../db/db'
import { loggedIntake, type StoredProfile } from '../db/hooks'
import { addDays, dayKey, daysBetween } from './dates'
import { computeTargets, initialTdee, weeklyCheckin, type CheckinResult } from './tdee'
import { toast } from './toast'
import { computeTrend } from './trend'

export interface Amount {
  grams: number
  portionLabel: string
  qty: number
}

/**
 * How an amount reads in lists. portionLabel is the portion's own label ("1 chapati",
 * "1 serving (38 g)"), or "g" for plain grams, or free text with qty 1 (AI items, quick add).
 */
export function describeAmount({ qty, portionLabel, grams }: Amount): string {
  const q = Math.round(qty * 100) / 100
  if (portionLabel === 'g') return `${Math.round(grams)} g`
  if (portionLabel === 'ml') return `${Math.round(qty)} ml`
  if (q === 1) return portionLabel
  if (/^1 /.test(portionLabel)) return `${q} ${portionLabel.slice(2)}`
  return `${q} × ${portionLabel}`
}

/** Strip fields that only matter in the library (sync metadata) before copying a food into a log entry. */
export function snapshot(food: Food): Food {
  const { id, name, brand, source, per100, portions, barcode, category } = food
  return { id, name, brand, source, per100, portions, barcode, category }
}

export async function logFood(date: string, meal: Meal, food: Food, amount: Amount, aiEstimate = false) {
  return save<LogEntry>('entries', {
    id: newId(), date, meal, food: snapshot(food), ...amount, aiEstimate, createdAt: Date.now(),
  })
}

export async function updateEntry(entry: LogEntry, patch: Partial<LogEntry>) {
  return save<LogEntry>('entries', { ...entry, ...patch })
}

/** Deletes something and offers to bring it back, so one stray tap can't lose it. */
export async function deleteWithUndo(table: SyncedTable, id: string, name: string) {
  await softDelete(table, id)
  toast(`Deleted ${name}`, { label: 'Undo', run: () => void restoreDeleted(table, [id]) })
}

export async function copyMeal(fromDate: string, fromMeal: Meal, toDate: string, toMeal: Meal = fromMeal) {
  const src = (await db.entries.where('date').equals(fromDate).toArray()).filter((e) => alive(e) && e.meal === fromMeal)
  const now = Date.now()
  await saveMany<LogEntry>('entries', src.map((e, i) => ({
    ...e, id: newId(), date: toDate, meal: toMeal, createdAt: now + i, deleted: undefined,
  })))
  return src.length
}

export async function saveMealTemplate(name: string, entries: LogEntry[]) {
  return save<SavedMeal>('meals', {
    id: newId(), name,
    items: entries.map((e) => ({ food: e.food, grams: e.grams, portionLabel: e.portionLabel, qty: e.qty })),
  })
}

export async function logSavedMeal(meal: SavedMeal, date: string, to: Meal) {
  const now = Date.now()
  await saveMany<LogEntry>('entries', meal.items.map((it, i) => ({
    id: newId(), date, meal: to, food: it.food, grams: it.grams, portionLabel: it.portionLabel, qty: it.qty, createdAt: now + i,
  })))
}

export async function toggleFavorite(food: Food) {
  const existing = await db.favorites.get(food.id)
  if (alive(existing)) await save<Favorite>('favorites', { ...existing, deleted: 1 })
  else await save<Favorite>('favorites', { id: food.id, food: snapshot(food) })
}

export async function logWeight(date: string, kg: number) {
  await save<WeightEntry>('weights', { id: date, kg })
}

/** Distinct foods logged recently, most recent first. */
export async function recentFoods(limit = 25): Promise<Food[]> {
  const from = addDays(dayKey(), -45)
  const entries = (await db.entries.where('date').aboveOrEqual(from).toArray()).filter(alive)
  entries.sort((a, b) => b.createdAt - a.createdAt)
  const seen = new Set<string>()
  const out: Food[] = []
  for (const e of entries) {
    if (e.food.source === 'quick' || e.food.source === 'ai' || seen.has(e.food.id)) continue
    seen.add(e.food.id)
    out.push(e.food)
    if (out.length >= limit) break
  }
  return out
}

export interface CheckinOutcome {
  ran: boolean
  result?: CheckinResult
  prevTdee?: number
  daysUntilNext?: number
}

/**
 * Weekly check-in, run when the app opens. Uses up to 21 days (at least 10) of history ending
 * yesterday. Only saves when the estimate was actually updated, so a week without enough data is
 * retried on the next open instead of being skipped.
 */
export async function maybeRunCheckin(force = false): Promise<CheckinOutcome> {
  const profile = await getSetting<StoredProfile>(SETTING.profile)
  if (!profile) return { ran: false }
  const today = dayKey()
  const checkins = (await db.checkins.toArray()).filter(alive).sort((a, b) => b.date.localeCompare(a.date))
  const last = checkins[0]
  if (!force && last && daysBetween(last.date, today) < 7) return { ran: false, daysUntilNext: 7 - daysBetween(last.date, today) }

  const weights = (await db.weights.toArray()).filter(alive).map((w) => ({ date: w.id, kg: w.kg }))
  if (weights.length === 0) return { ran: false }
  const end = addDays(today, -1)
  const firstWeigh = weights.reduce((m, w) => (w.date < m ? w.date : m), weights[0].date)
  const history = daysBetween(firstWeigh, end) + 1
  const windowDays = Math.min(21, history)
  const trend = computeTrend(weights, end)
  const kg = trend.length ? trend[trend.length - 1].trend : profile.startKg
  const prevTdee = (await getSetting<number>(SETTING.tdee)) ?? initialTdee(profile, kg)

  if (windowDays < 10) {
    return { ran: false, result: { tdee: prevTdee, loggedDays: 0, windowDays: 10, status: 'not-enough-data' }, prevTdee }
  }
  const intake = await loggedIntake(addDays(end, -(windowDays - 1)), end)
  const result = weeklyCheckin({ prevTdee, intake, trend, endDate: end, windowDays })
  if (result.status !== 'updated') return { ran: false, result, prevTdee }

  await setSetting(SETTING.tdee, result.tdee)
  await save<Checkin>('checkins', {
    id: newId(), date: today, tdee: result.tdee, observed: result.observed, loggedDays: result.loggedDays,
    trendKg: kg, targets: computeTargets(profile, result.tdee, kg),
  })
  return { ran: true, result, prevTdee }
}
