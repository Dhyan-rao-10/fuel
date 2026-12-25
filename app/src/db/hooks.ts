import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { addDays, dayKey } from '../lib/dates'
import { scale, sumNutrients, type Totals } from '../lib/nutrients'
import { computeTargets, initialTdee, type Profile, type Targets } from '../lib/tdee'
import { computeTrend, type TrendPoint } from '../lib/trend'
import { alive, db, SETTING, type LogEntry } from './db'

/** undefined while loading, null when not set. */
export function useSetting<T>(id: string): T | null | undefined {
  return useLiveQuery(async () => {
    const r = await db.settings.get(id)
    return r && !r.deleted ? (r.value as T) : null
  }, [id])
}

/**
 * iPhones ask before a Home Screen app may use the live camera, every time the app is opened, and
 * don't let it remember the answer. A photo taken with the iPhone's own camera never asks.
 */
export const usePhotoScan = () => useSetting<boolean>(SETTING.photoScan) === true

export function useEntries(date: string): LogEntry[] | undefined {
  return useLiveQuery(
    async () => (await db.entries.where('date').equals(date).toArray())
      .filter(alive)
      .sort((a, b) => a.createdAt - b.createdAt),
    [date],
  )
}

export function entryNutrients(e: LogEntry) {
  return scale(e.food.per100, e.grams)
}

export function totalsOf(entries: LogEntry[]): Totals {
  return sumNutrients(entries.map(entryNutrients))
}

export function useWeights() {
  return useLiveQuery(async () => (await db.weights.toArray()).filter(alive).map((w) => ({ date: w.id, kg: w.kg })), [])
}

export function useTrend(): TrendPoint[] | undefined {
  const weights = useWeights()
  return useMemo(() => (weights ? computeTrend(weights, dayKey()) : undefined), [weights])
}

export function latestKg(trend: TrendPoint[] | undefined, profileFallback?: number): number | undefined {
  if (trend && trend.length) return trend[trend.length - 1].trend
  return profileFallback
}

export type StoredProfile = Profile & { startKg: number }

export interface CurrentTargets {
  targets: Targets
  tdee: number
  kg: number
  manual: boolean
}

/** Targets in force today: manual override, else adaptive targets from the current estimate. */
export function useTargets(): CurrentTargets | undefined | null {
  const profile = useSetting<StoredProfile>(SETTING.profile)
  const tdee = useSetting<number>(SETTING.tdee)
  const manual = useSetting<Targets>(SETTING.manualTargets)
  const trend = useTrend()
  return useMemo(() => {
    if (profile === undefined || tdee === undefined || manual === undefined) return undefined
    if (!profile) return null
    const kg = latestKg(trend, profile.startKg) ?? profile.startKg
    const est = tdee ?? initialTdee(profile, kg)
    if (manual) return { targets: manual, tdee: est, kg, manual: true }
    return { targets: computeTargets(profile, est, kg), tdee: est, kg, manual: false }
  }, [profile, tdee, manual, trend])
}

/** kcal eaten per day for days that are logged and not flagged incomplete. */
export async function loggedIntake(from: string, to: string): Promise<Map<string, number>> {
  const [entries, days] = await Promise.all([
    db.entries.where('date').between(from, to, true, true).toArray(),
    db.days.where('id').between(from, to, true, true).toArray(),
  ])
  const incomplete = new Set(days.filter((d) => alive(d) && d.incomplete).map((d) => d.id))
  const map = new Map<string, number>()
  for (const e of entries.filter(alive)) {
    if (incomplete.has(e.date)) continue
    map.set(e.date, (map.get(e.date) ?? 0) + (entryNutrients(e).kcal ?? 0))
  }
  // A day with only a chai logged was almost certainly not fully logged; counting it would drag the
  // burn estimate down. Treat very low days as incomplete.
  for (const [day, kcal] of map) if (kcal < MIN_LOGGED_KCAL) map.delete(day)
  return map
}

/** Days below this are treated as not fully logged by the weekly check-in. */
export const MIN_LOGGED_KCAL = 800

/** `full`: finished days that count, by the same rule as the weekly check-in. */
export function useIntakeHistory(days: number) {
  return useLiveQuery(async () => {
    const to = dayKey()
    const from = addDays(to, -(days - 1))
    const [rows, full] = await Promise.all([db.entries.where('date').between(from, to, true, true).toArray(), loggedIntake(from, addDays(to, -1))])
    const byDay = new Map<string, LogEntry[]>()
    for (const e of rows.filter(alive)) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e])
    return { from, to, byDay, full: new Set(full.keys()) }
  }, [days])
}
