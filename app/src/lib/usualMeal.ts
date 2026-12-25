// A whole meal in one tap: what you normally have at it, or failing that, what you had last time.
import { alive, db, type LogEntry, type Meal } from '../db/db'
import { addDays } from './dates'
import { foodKey, type LoggedFood } from './recents'

export interface UsualMeal {
  kind: 'usual' | 'last'
  /** For 'last': the day it was. */
  date?: string
  items: LoggedFood[]
}

const LOOK_BACK = 10
const MIN_DAYS = 3

/** `entries`: earlier days only. Usual means on at least half of the last 10 days you logged this meal. */
export function usualMeal(entries: LogEntry[], meal: Meal): UsualMeal | undefined {
  const byDay = new Map<string, LogEntry[]>()
  for (const e of entries) {
    if (e.meal !== meal || e.food.name === 'Quick add') continue
    byDay.set(e.date, [...(byDay.get(e.date) ?? []), e])
  }
  const days = [...byDay].sort((a, b) => b[0].localeCompare(a[0])).slice(0, LOOK_BACK)
  if (!days.length) return undefined
  const seen = new Map<string, { n: number; item: LoggedFood }>()
  for (const [, list] of days) {
    const today = new Set<string>()
    for (const e of [...list].sort((a, b) => b.createdAt - a.createdAt)) {
      const key = foodKey(e.food)
      if (today.has(key)) continue
      today.add(key)
      const s = seen.get(key)
      if (s) s.n++
      else seen.set(key, { n: 1, item: toLogged(e) }) // newest first, so this is last time's amount
    }
  }
  const usual = [...seen.values()].filter((s) => s.n >= MIN_DAYS && s.n * 2 >= days.length).sort((a, b) => b.n - a.n)
  if (usual.length) return { kind: 'usual', items: usual.map((s) => s.item) }
  const [date, list] = days[0]
  return { kind: 'last', date, items: [...list].sort((a, b) => a.createdAt - b.createdAt).map(toLogged) }
}

const toLogged = (e: LogEntry): LoggedFood => ({ food: e.food, amount: { grams: e.grams, portionLabel: e.portionLabel, qty: e.qty }, ai: !!e.aiEstimate })

export async function loadEarlier(date: string): Promise<LogEntry[]> {
  return (await db.entries.where('date').between(addDays(date, -30), date, true, false).toArray()).filter(alive)
}
