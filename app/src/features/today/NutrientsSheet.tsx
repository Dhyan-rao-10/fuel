import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Card, Segmented, Sheet } from '../../components/ui'
import { alive, db, SETTING, type LogEntry } from '../../db/db'
import { loggedIntake, totalsOf, useSetting, useTargets, type StoredProfile } from '../../db/hooks'
import { addDays, prettyDay } from '../../lib/dates'
import { averageDay, fmt, fmtAuto, MICROS, NUTRIENT_INFO, type NutrientKey } from '../../lib/nutrients'

/** Day's fibre, vitamins and minerals against approximate ICMR-NIN 2020 daily targets. */
export function NutrientsSheet({ date, entries, onClose }: { date: string; entries: LogEntry[]; onClose: () => void }) {
  const profile = useSetting<StoredProfile>(SETTING.profile)
  const current = useTargets()
  const [view, setView] = useState<'day' | 'week'>('day')
  // One day of vitamins says little (the body stores most of them); a week shows real gaps.
  const week = useLiveQuery(async () => {
    const from = addDays(date, -6)
    const full = await loggedIntake(from, date)
    const rows = (await db.entries.where('date').between(from, date, true, true).toArray()).filter(alive)
    return [...full.keys()].map((d) => totalsOf(rows.filter((e) => e.date === d)))
  }, [date, entries])
  const totals = view === 'week' ? averageDay(week ?? []) : totalsOf(entries)
  const sex = profile?.sex ?? 'male'

  const goalFor = (k: NutrientKey): { value: number; kind: 'reach' | 'limit' } | undefined => {
    const info = NUTRIENT_INFO[k]
    if (k === 'satFat' && current) return { value: (current.targets.kcal * 0.1) / 9, kind: 'limit' }
    if (info.rda) return { value: info.rda[sex], kind: 'reach' }
    if (info.limit) return { value: info.limit, kind: 'limit' }
  }

  return (
    <Sheet title="Nutrients" onClose={onClose}>
      <div className="space-y-3 p-4">
        <Segmented value={view} onChange={setView} options={[{ value: 'day', label: prettyDay(date) }, { value: 'week', label: '7-day average' }]} />
        <p className="text-sm text-muted">
          {view === 'week' && (week?.length ? `Averaged over ${week.length} full day${week.length === 1 ? '' : 's'}. ` : 'No fully logged days in this week yet. ')}
          Targets are approximate adult values based on ICMR-NIN 2020. Numbers are a minimum when some foods have no data for a nutrient.
        </p>
        <Card className="divide-y divide-line py-1">
          {MICROS.map((k) => {
            const v = totals.values[k]
            const g = goalFor(k)
            const pct = g ? (v / g.value) * 100 : 0
            const missing = totals.missing[k]
            const color = !g ? 'var(--muted)'
              : g.kind === 'limit' ? (pct > 100 ? 'var(--bad)' : 'var(--good)')
              : pct >= 100 ? 'var(--good)' : pct >= 50 ? 'var(--carbs)' : 'var(--muted)'
            return (
              <div key={k} className="py-2.5">
                <div className="flex items-baseline justify-between text-sm">
                  <span>{NUTRIENT_INFO[k].label}</span>
                  <span className="tabular">
                    {fmtAuto(v)}{missing > 0 && '+'} {g && <span className="text-muted">/ {fmtAuto(g.value)}</span>} {NUTRIENT_INFO[k].unit}
                  </span>
                </div>
                {g && (
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: color }} />
                  </div>
                )}
                {missing > 0 && totals.count > 0 && (
                  <div className="mt-1 text-xs text-muted">No data for {missing} of {totals.count} foods{g?.kind === 'limit' ? '' : ` · ${fmt(pct)}% so far`}</div>
                )}
              </div>
            )
          })}
        </Card>
      </div>
    </Sheet>
  )
}
