// What you log often and how much of it, so eating the same thing again takes one tap.
import { alive, db, type Food, type LogEntry, type Meal } from '../db/db'
import type { Amount } from './actions'
import { memoryKey } from './aiMemory'
import { addDays, dayKey } from './dates'

export interface LoggedFood {
  food: Food
  /** The amount you logged last time (at this meal, for a meal's usual foods). */
  amount: Amount
  ai: boolean
}

export interface FoodHistory {
  /** Foods you often have at this meal, most often first. */
  usual: LoggedFood[]
  /** Everything else, most recent first. */
  recent: LoggedFood[]
  /** The last time each food was logged, by foodKey. */
  last: Map<string, LoggedFood>
}

/** AI estimates and quick adds get a new id every time, so those are the same food when the name is. */
export const foodKey = (f: Food) => (f.source === 'ai' || f.source === 'quick' ? `name:${memoryKey(f.name)}` : f.id)

const USUAL_MIN_DAYS = 3
const USUAL_MAX = 6

export function summarise(entries: LogEntry[], meal?: Meal, limit = 25): FoodHistory {
  const newest = [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
  const last = new Map<string, LoggedFood>()
  const atMeal = new Map<string, { latest: LoggedFood; days: Set<string> }>()
  for (const e of newest) {
    if (e.food.name === 'Quick add') continue // unnamed: nothing to recognise it by
    const key = foodKey(e.food)
    const item: LoggedFood = { food: e.food, amount: { grams: e.grams, portionLabel: e.portionLabel, qty: e.qty }, ai: !!e.aiEstimate }
    if (!last.has(key)) last.set(key, item)
    if (e.meal !== meal) continue
    const m = atMeal.get(key)
    if (m) m.days.add(e.date)
    else atMeal.set(key, { latest: item, days: new Set([e.date]) })
  }
  const usualKeys = [...atMeal].filter(([, m]) => m.days.size >= USUAL_MIN_DAYS)
    .sort((a, b) => b[1].days.size - a[1].days.size).slice(0, USUAL_MAX).map(([k]) => k)
  return {
    usual: usualKeys.map((k) => atMeal.get(k)!.latest),
    recent: [...last].filter(([k]) => !usualKeys.includes(k)).slice(0, limit).map(([, v]) => v),
    last,
  }
}

export async function foodHistory(meal?: Meal): Promise<FoodHistory> {
  const rows = await db.entries.where('date').aboveOrEqual(addDays(dayKey(), -45)).toArray()
  return summarise(rows.filter(alive), meal)
}
