import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Empty, Segmented, Sheet } from '../../components/ui'
import { alive, db, SETTING, type LogEntry } from '../../db/db'
import { loggedIntake, totalsOf, useSetting, useTargets, type StoredProfile } from '../../db/hooks'
import { addDays, prettyDay } from '../../lib/dates'
import { averageDay, fmtAuto, MICROS, NUTRIENT_INFO, type NutrientKey } from '../../lib/nutrients'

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
    <Sheet title="Vitamins and minerals" onClose={onClose}>
      <div className="px-4 pt-1 pb-4">
        <Segmented value={view} onChange={setView} options={[{ value: 'day', label: prettyDay(date) }, { value: 'week', label: '7-day average' }]} />
        {view === 'week' && <p className="pt-3 text-sm text-muted">{week?.length ? `Average of ${week.length} full day${week.length === 1 ? '' : 's'}.` : ''}</p>}
        {(view === 'day' ? !entries.length : week && !week.length) ? <Empty>{view === 'day' ? 'Nothing logged yet.' : 'No full days logged this week.'}</Empty> : <div className="divide-y divide-line">
          {MICROS.map((k) => {
            const v = totals.values[k]
            const g = goalFor(k)
            const pct = g ? (v / g.value) * 100 : 0
            const missing = totals.missing[k]
            const color = !g ? 'var(--muted)'
              : g.kind === 'limit' ? (pct > 100 ? 'var(--bad)' : 'var(--good)')
              : pct >= 100 ? 'var(--good)' : 'var(--accent)'
            return (
              <div key={k} className="py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span>{NUTRIENT_INFO[k].label}</span>
                  <span className="tabular shrink-0 text-sm">
                    {fmtAuto(v)}{missing > 0 && '+'}{' '}
                    <span className="text-muted">{g && (g.kind === 'limit' ? `of max ${fmtAuto(g.value)} ` : `of ${fmtAuto(g.value)} `)}{NUTRIENT_INFO[k].unit}</span>
                  </span>
                </div>
                {g && (
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct)}%`, background: color }} />
                  </div>
                )}
              </div>
            )
          })}
        </div>}
        <p className="pt-4 text-xs text-muted">Goals are approximate, for adults in India (ICMR-NIN 2020). A + means some foods don't list that nutrient, so the real number is higher.</p>
      </div>
    </Sheet>
  )
}
