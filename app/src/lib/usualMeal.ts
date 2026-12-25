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

/** `entries`: earlier days only. Usual means foods you have together on at least half of the last 10 days you logged this meal. */
export function usualMeal(entries: LogEntry[], meal: Meal): UsualMeal | undefined {
  const byDay = new Map<string, LogEntry[]>()
  for (const e of entries) {
    if (e.meal !== meal || e.food.name === 'Quick add') continue
    byDay.set(e.date, [...(byDay.get(e.date) ?? []), e])
  }
  const days = [...byDay].sort((a, b) => b[0].localeCompare(a[0])).slice(0, LOOK_BACK)
  if (!days.length) return undefined
  /** Each food's latest amount. */
  const seen = new Map<string, LoggedFood>()
  for (const [, list] of days) {
    for (const e of [...list].sort((a, b) => b.createdAt - a.createdAt)) {
      const key = foodKey(e.food)
      if (!seen.has(key)) seen.set(key, toLogged(e)) // newest first
    }
  }
  // Built up one food at a time from days that had all the foods so far, so rice you swap for pulao
  // on other days doesn't turn into both.
  const usual: string[] = []
  let together = days.map(([, list]) => new Set(list.map((e) => foodKey(e.food))))
  for (;;) {
    const next = [...seen].filter(([k]) => !usual.includes(k))
      .map(([k]) => ({ k, n: together.filter((d) => d.has(k)).length }))
      .reduce((a, b) => (b.n > a.n ? b : a), { k: '', n: 0 })
    if (next.n < MIN_DAYS || next.n * 2 < together.length) break
    usual.push(next.k)
    together = together.filter((d) => d.has(next.k))
  }
  if (usual.length) return { kind: 'usual', items: usual.map((k) => seen.get(k)!) }
  const [date, list] = days[0]
  return { kind: 'last', date, items: [...list].sort((a, b) => a.createdAt - b.createdAt).map(toLogged) }
}

const toLogged = (e: LogEntry): LoggedFood => ({ food: e.food, amount: { grams: e.grams, portionLabel: e.portionLabel, qty: e.qty }, ai: !!e.aiEstimate })

export async function loadEarlier(date: string): Promise<LogEntry[]> {
  return (await db.entries.where('date').between(addDays(date, -30), date, true, false).toArray()).filter(alive)
}
