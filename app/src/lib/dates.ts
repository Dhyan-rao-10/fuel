/** Day keys are local-time YYYY-MM-DD strings. */
export function dayKey(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 12) // noon avoids DST edge cases
}

export function addDays(key: string, n: number): string {
  const d = parseDay(key)
  d.setDate(d.getDate() + n)
  return dayKey(d)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86_400_000)
}

export function dayRange(from: string, to: string): string[] {
  const out: string[] = []
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k)
  return out
}

export function prettyDay(key: string, today = dayKey()): string {
  if (key === today) return 'Today'
  if (key === addDays(today, -1)) return 'Yesterday'
  if (key === addDays(today, 1)) return 'Tomorrow'
  return parseDay(key).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
}

/** For the end of a sentence: "today", "yesterday", "on Tue, 22 Dec". */
export function onDay(key: string, today = dayKey()): string {
  const day = prettyDay(key, today)
  return /\d/.test(day) ? `on ${day}` : day.toLowerCase()
}

export function shortDay(key: string): string {
  return parseDay(key).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

/** Days in a row with a weigh-in, counting back from `date` (or the day before, if `date` has none yet). */
export function weighInStreak(days: Set<string>, date: string): number {
  let d = days.has(date) ? date : addDays(date, -1)
  let n = 0
  while (days.has(d)) {
    n++
    d = addDays(d, -1)
  }
  return n
}
