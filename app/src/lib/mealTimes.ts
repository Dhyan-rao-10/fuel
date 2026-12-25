// Which meal you're probably adding now, learned from when you actually log each one.
import { useLiveQuery } from 'dexie-react-hooks'
import { alive, db, type LogEntry, type Meal } from '../db/db'
import { addDays, dayKey } from './dates'

const ORDER: Meal[] = ['breakfast', 'lunch', 'snacks', 'dinner']
const HOUR = 60
/** Used until there are enough days to learn from. */
const DEFAULT: Record<Meal, number> = { breakfast: 9 * HOUR, lunch: 13.5 * HOUR, snacks: 17.5 * HOUR, dinner: 21 * HOUR }
const MIN_DAYS = 4
/** The day starts at 4 am here, so a midnight dinner counts as late, not early. */
const START = 4 * HOUR

const minutes = (d: Date) => (d.getHours() * HOUR + d.getMinutes() - START + 24 * HOUR) % (24 * HOUR)

export type MealTimes = Record<Meal, number>

/** Your middle logging time for each meal, in minutes after 4 am. */
export function learnTimes(entries: Pick<LogEntry, 'date' | 'meal' | 'createdAt'>[]): MealTimes {
  const first = new Map<string, number>()
  for (const e of entries) {
    const at = new Date(e.createdAt)
    // Skip meals filled in later: only what was logged on the day itself, or just after midnight.
    const day = dayKey(new Date(e.createdAt - START * 60_000))
    if (day !== e.date) continue
    const key = `${e.meal} ${e.date}`
    const m = minutes(at)
    first.set(key, Math.min(first.get(key) ?? Infinity, m))
  }
  const times = {} as MealTimes
  for (const meal of ORDER) {
    const list = [...first].filter(([k]) => k.startsWith(`${meal} `)).map(([, m]) => m).sort((a, b) => a - b)
    times[meal] = list.length >= MIN_DAYS ? list[Math.floor(list.length / 2)] : DEFAULT[meal] - START
  }
  return times
}

/** Has it been long enough since a meal's last food to assume you're on to the next one? */
const NEXT_MEAL_AFTER = 75 * 60_000

export function guessMeal(times: MealTimes, now: Date, todays: Pick<LogEntry, 'meal' | 'createdAt'>[] = []): Meal {
  const m = minutes(now)
  const meals = [...ORDER].sort((a, b) => times[a] - times[b])
  let i = meals.length - 1
  while (i > 0 && m < (times[meals[i - 1]] + times[meals[i]]) / 2) i--
  const logged = todays.filter((e) => e.meal === meals[i])
  const next = meals[i + 1]
  if (logged.length && next && !todays.some((e) => e.meal === next)
    && now.getTime() - Math.max(...logged.map((e) => e.createdAt)) > NEXT_MEAL_AFTER) return next
  return meals[i]
}

/** undefined while loading. */
export function useMealTimes(): MealTimes | undefined {
  return useLiveQuery(async () => {
    const rows = await db.entries.where('date').aboveOrEqual(addDays(dayKey(), -30)).toArray()
    return learnTimes(rows.filter(alive))
  }, [])
}

export async function currentMeal(now = new Date()): Promise<Meal> {
  const rows = (await db.entries.where('date').aboveOrEqual(addDays(dayKey(now), -30)).toArray()).filter(alive)
  return guessMeal(learnTimes(rows), now, rows.filter((e) => e.date === dayKey(now)))
}
