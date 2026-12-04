import { addDays, daysBetween } from './dates'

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
