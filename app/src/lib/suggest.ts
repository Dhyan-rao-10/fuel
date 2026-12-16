// What the AI is told when you ask what to eat: today's log, what's left of your targets, and the
// foods you usually log, so ideas fit your day and your kitchen.
import { alive, db, MEALS, type LogEntry, type Meal } from '../db/db'
import { entryNutrients, totalsOf } from '../db/hooks'
import { describeAmount } from './actions'
import type { Suggestions } from './api'
import { addDays } from './dates'
import type { Targets } from './tdee'

/** The meal you're most likely planning at this time of day. */
export function mealNow(now = new Date()): Meal {
  const h = now.getHours() + now.getMinutes() / 60
  return h < 4 ? 'dinner' : h < 12 ? 'breakfast' : h < 15.5 ? 'lunch' : h < 19 ? 'snacks' : 'dinner'
}

const mealLabel = (m: Meal) => MEALS.find((x) => x.id === m)!.label.toLowerCase()

/** Names you logged most in the last 30 days, most often first. */
export async function usualFoods(date: string, limit = 40): Promise<string[]> {
  const from = addDays(date, -30)
  const rows = (await db.entries.where('date').between(from, date, true, true).toArray()).filter(alive)
  const count = new Map<string, number>()
  for (const e of rows) if (e.food.source !== 'quick') count.set(e.food.name, (count.get(e.food.name) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name]) => name.slice(0, 60))
}

export function dayContext({ entries, targets, meal, usual, now = new Date() }: {
  entries: LogEntry[]
  targets?: Targets
  meal: Meal
  usual: string[]
  now?: Date
}): string {
  const r = Math.round
  const total = totalsOf(entries).values
  const lines = [`Time now: ${now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. I'm asking about ${mealLabel(meal)}.`]
  for (const m of MEALS) {
    const list = entries.filter((e) => e.meal === m.id)
    if (!list.length) { lines.push(`${m.label}: nothing logged`); continue }
    const kcal = list.reduce((s, e) => s + (entryNutrients(e).kcal ?? 0), 0)
    lines.push(`${m.label} (${r(kcal)} kcal): ${list.map((e) => `${e.food.name.slice(0, 60)}, ${describeAmount(e)}, ${r(entryNutrients(e).kcal ?? 0)} kcal`).join('; ')}`)
  }
  lines.push(`Eaten today: ${r(total.kcal)} kcal, protein ${r(total.protein)} g, carbs ${r(total.carbs)} g, fat ${r(total.fat)} g`)
  if (targets) {
    lines.push(`Daily target: ${r(targets.kcal)} kcal, protein ${r(targets.protein)} g, carbs ${r(targets.carbs)} g, fat ${r(targets.fat)} g`)
    lines.push(`Left today: ${r(targets.kcal - total.kcal)} kcal, protein ${r(targets.protein - total.protein)} g`)
  }
  if (usual.length) lines.push(`Foods I usually eat: ${usual.join('; ')}`)
  return lines.join('\n').slice(0, 8000)
}

/** Questions offered as one-tap buttons. */
export function starters(meal: Meal): { label: string; question: string }[] {
  const m = mealLabel(meal)
  const your = m === 'snacks' ? 'my snacks' : m
  return [
    { label: '350 more kcal', question: `How can I get 350 more calories for ${your}?` },
    { label: 'More protein', question: `What can I add to ${your} for 25 g more protein?` },
    { label: 'Quick, no cooking', question: `What can I have for ${your} that needs no cooking?` },
    { label: 'Stay on target', question: `What should I have for ${your} to stay on track for today's targets?` },
  ]
}

/** An earlier answer in a few words, so a follow-up like "without eggs" makes sense. */
export const answerSummary = (s: Suggestions) =>
  [s.reply, ...s.ideas.map((i) => `${i.title}: ${i.items.map((x) => `${x.qty} ${x.unit} ${x.name}`).join(', ')}`)].join(' | ').slice(0, 1500)
