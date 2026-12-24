import { addDays, daysBetween } from './dates'

/** Weigh-ins this far from the trend are more likely a typo than a real change. */
const UNLIKELY_KG = 3

export interface WeightPoint {
  date: string
  kg: number
}

export interface TrendPoint {
  date: string
  /** The scale reading that day, if any. */
  kg?: number
  /** Smoothed trend weight. */
  trend: number
}

/**
 * Exponentially smoothed weight trend (the "Hacker's Diet" approach MacroFactor-style apps use).
 * Daily water/food swings of 1-2 kg are damped so the real direction shows. Days between weigh-ins
 * are filled by linear interpolation; after the last weigh-in the trend stays flat.
 */
export function computeTrend(weights: WeightPoint[], until?: string, alpha = 0.1): TrendPoint[] {
  const pts = [...weights].filter((w) => w.kg > 0).sort((a, b) => a.date.localeCompare(b.date))
  if (pts.length === 0) return []
  const end = until && until > pts[pts.length - 1].date ? until : pts[pts.length - 1].date
  const byDate = new Map(pts.map((p) => [p.date, p.kg]))

  const out: TrendPoint[] = []
  let trend = pts[0].kg
  let i = 0 // index of the last weigh-in at or before the current day
  for (let d = pts[0].date; d <= end; d = addDays(d, 1)) {
    while (i + 1 < pts.length && pts[i + 1].date <= d) i++
    const actual = byDate.get(d)
    let value: number | undefined = actual
    if (value == null && i + 1 < pts.length) {
      // interpolate between pts[i] and pts[i+1]
      const a = pts[i], b = pts[i + 1]
      const t = daysBetween(a.date, d) / daysBetween(a.date, b.date)
      value = a.kg + (b.kg - a.kg) * t
    }
    if (value != null) trend = trend + alpha * (value - trend)
    out.push({ date: d, kg: actual, trend })
  }
  return out
}

export function trendOn(trend: TrendPoint[], date: string): number | undefined {
  if (trend.length === 0 || date < trend[0].date) return undefined
  const last = trend[trend.length - 1]
  if (date >= last.date) return last.trend
  return trend[daysBetween(trend[0].date, date)]?.trend
}

/**
 * How fast your weight is really moving, kg per week: the slope of a straight line through the
 * weigh-ins of the last `days` days. The smoothed trend runs about 9 days behind the scale, so
 * reading the pace off it shows too little in the first weeks. Undefined until there are at least
 * 7 weigh-ins spread over 2 weeks; before that, water swings are bigger than the change itself.
 */
export function weeklyPace(weights: WeightPoint[], today: string, days = 21): number | undefined {
  const from = addDays(today, -(days - 1))
  const pts = weights.filter((w) => w.kg > 0 && w.date >= from && w.date <= today).map((w) => ({ x: daysBetween(from, w.date), y: w.kg }))
  if (pts.length < 7) return undefined
  const xs = pts.map((p) => p.x)
  if (Math.max(...xs) - Math.min(...xs) < 13) return undefined
  const mx = xs.reduce((a, b) => a + b, 0) / pts.length
  const my = pts.reduce((s, p) => s + p.y, 0) / pts.length
  const sxx = pts.reduce((s, p) => s + (p.x - mx) ** 2, 0)
  return (pts.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / sxx) * 7
}

/** Why a typed weight looks wrong, or undefined if it's fine. `sure`: it can't be right at all. */
export function weightProblem(kg: number | undefined, trendKg?: number): { message: string; sure: boolean } | undefined {
  if (!kg || kg <= 20 || kg >= 400) return { message: 'Enter your weight in kg, like 62.5.', sure: true }
  const diff = trendKg == null ? 0 : kg - trendKg
  if (Math.abs(diff) > UNLIKELY_KG) {
    return { message: `That's ${Math.abs(diff).toFixed(1)} kg ${diff > 0 ? 'above' : 'below'} your trend. Save again if it's right.`, sure: false }
  }
  return undefined
}
