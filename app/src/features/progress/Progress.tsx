import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts'
import { Button, Card, Empty, Screen, ScreenTitle, Segmented, Sheet, Skeleton } from '../../components/ui'
import { alive, db, SETTING } from '../../db/db'
import { entryNutrients, useIntakeHistory, useSetting, useTargets, useTrend, useWeights, type StoredProfile } from '../../db/hooks'
import { addDays, dayKey, dayRange, prettyDay, shortDay } from '../../lib/dates'
import { fmt } from '../../lib/nutrients'
import { goalPace } from '../../lib/tdee'
import { weeklyPace } from '../../lib/trend'
import { WeightSheet } from '../weight/WeightSheet'

type Range = 30 | 90 | 365

const axis = { fontSize: 12, fill: 'var(--muted)' }
const tip = { contentStyle: { background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 12 }, labelFormatter: (l: unknown) => shortDay(String(l)) }

export function Progress() {
  const [range, setRange] = useState<Range>(30)
  /** The day being weighed in or corrected. */
  const [logging, setLogging] = useState<string | null>(null)
  const [listing, setListing] = useState(false)
  const [show, setShow] = useState<'kcal' | 'protein'>('kcal')
  const profile = useSetting<StoredProfile>(SETTING.profile)
  const weights = useWeights()
  const trend = useTrend()
  const current = useTargets()
  const history = useIntakeHistory(range)
  const checkins = useLiveQuery(async () => (await db.checkins.toArray()).filter(alive).sort((a, b) => a.date.localeCompare(b.date)), [])

  const from = addDays(dayKey(), -(range - 1))
  const weightData = useMemo(
    () => (trend ?? []).filter((p) => p.date >= from).map((p) => ({ date: p.date, kg: p.kg, trend: Math.round(p.trend * 100) / 100 })),
    [trend, from],
  )

  const intakeData = useMemo(() => {
    if (!history) return []
    return dayRange(history.from, history.to).map((d) => {
      const list = history.byDay.get(d) ?? []
      const n = list.reduce((s, e) => { const x = entryNutrients(e); return { kcal: s.kcal + (x.kcal ?? 0), protein: s.protein + (x.protein ?? 0) } }, { kcal: 0, protein: 0 })
      return { date: d, kcal: Math.round(n.kcal), protein: Math.round(n.protein), full: history.full.has(d) }
    })
  }, [history])

  const logged = intakeData.filter((d) => d.full)
  const avgKcal = logged.length ? logged.reduce((s, d) => s + d.kcal, 0) / logged.length : undefined
  const target = current?.targets[show]
  const chart = intakeData.map((d) => ({ date: d.date, full: d.full ? d[show] : 0, partial: d.full ? 0 : d[show] }))
  const avgProtein = logged.length ? logged.reduce((s, d) => s + d.protein, 0) / logged.length : undefined

  const latest = trend?.at(-1)
  const pace = weights && weeklyPace(weights, dayKey())
  const goal = profile && latest ? goalPace(profile, latest.trend) : undefined

  return (
    <>
      <Screen>
        <ScreenTitle right={<button className="min-h-11 pl-3 font-semibold text-accent" onClick={() => setLogging(dayKey())}>Weigh in</button>}>Progress</ScreenTitle>
        <Segmented className="mt-1" value={String(range) as `${Range}`} onChange={(v) => setRange(Number(v) as Range)} options={[
          { value: '30', label: '1 month' }, { value: '90', label: '3 months' }, { value: '365', label: '1 year' },
        ]} />
        {!weights || !history ? <Skeleton rows={6} /> : (
          <div className="space-y-4 pt-4">
            <Card>
              <h2 className="font-semibold">Weight</h2>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="tabular"><b className="text-2xl font-bold">{latest ? fmt(latest.trend, 1) : '–'}</b> kg</p>
                {pace != null && <p className="tabular text-sm">{signed(pace)} kg a week</p>}
              </div>
              {pace != null && goal != null && <Pace pace={pace} goal={goal} early={weights.length > 0 && trend!.length < 35} />}
              <div className="mt-3 h-52">
                {weightData.length > 1 ? (
                  <ResponsiveContainer>
                    <ComposedChart data={weightData} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                      <CartesianGrid stroke="var(--line)" vertical={false} />
                      <XAxis dataKey="date" tickFormatter={shortDay} tick={axis} minTickGap={24} />
                      <YAxis domain={['dataMin - 0.5', 'dataMax + 0.5']} tick={axis} tickFormatter={(v: number) => v.toFixed(1)} />
                      <Tooltip {...tip} formatter={(v, n) => [`${Number(v).toFixed(1)} kg`, n === 'trend' ? 'Smoothed' : 'Weighed']} />
                      <Scatter dataKey="kg" fill="var(--muted)" />
                      <Line dataKey="trend" stroke="var(--accent)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                ) : <Empty>Weigh in on a few mornings to see your line.</Empty>}
              </div>
              {weightData.length > 1 && <p className="pt-2 text-xs text-muted">Dots are your weigh-ins. The line smooths out daily water swings.</p>}
              {weights.length > 0 && <Button variant="ghost" className="mt-1 -mb-3 min-h-11 w-full text-base" onClick={() => setListing(true)}>All weigh-ins</Button>}
            </Card>

            <Card>
              <h2 className="font-semibold">Eaten a day</h2>
              <p className="tabular"><b className="text-2xl font-bold">{avgKcal != null ? fmt(avgKcal) : '–'}</b> kcal{avgProtein != null && <span className="text-muted"> · {fmt(avgProtein)} g protein</span>}</p>
              {avgKcal != null && avgProtein != null && current && (
                <p className="text-sm text-muted">Against your target: {gap(avgKcal - current.targets.kcal, 'kcal', 50)}, {gap(avgProtein - current.targets.protein, 'g protein', 5)}. From {logged.length} full day{logged.length === 1 ? '' : 's'}.</p>
              )}
              <Segmented className="mt-3" value={show} onChange={setShow} options={[{ value: 'kcal', label: 'Calories' }, { value: 'protein', label: 'Protein' }]} />
              <div className="mt-3 h-44">
                <ResponsiveContainer>
                  <BarChart data={chart} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                    <CartesianGrid stroke="var(--line)" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={shortDay} tick={axis} minTickGap={24} />
                    <YAxis tick={axis} />
                    <Tooltip
                      {...tip}
                      formatter={(v, n) => (Number(v) > 0 ? [`${fmt(Number(v))} ${show === 'kcal' ? 'kcal' : 'g'}`, n === 'full' ? 'Eaten' : 'Eaten (not a full day)'] : [])}
                      cursor={{ fill: 'var(--surface-2)' }}
                    />
                    {target != null && <ReferenceLine y={target} ifOverflow="extendDomain" stroke="var(--text)" strokeDasharray="4 4" />}
                    <Bar dataKey="full" stackId="day" fill="var(--accent)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                    <Bar dataKey="partial" stackId="day" fill="var(--muted)" fillOpacity={0.45} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="pt-2 text-xs text-muted">The dashed line is your target.{chart.some((d) => d.partial > 0) && " Grey days aren't complete, so they don't count."}</p>
            </Card>

            <Card>
              <h2 className="font-semibold">Burned a day</h2>
              <p className="tabular"><b className="text-2xl font-bold">{current ? fmt(current.tdee) : '–'}</b> kcal</p>
              <p className="text-sm text-muted">Worked out each week from what you eat and how your weight moves. Workouts are already in it.</p>
              {!!checkins?.length && (
                <>
                  <div className="mt-3 h-36">
                    <ResponsiveContainer>
                      <ComposedChart data={checkins.map((c) => ({ date: c.date, tdee: c.tdee, target: c.targets.kcal }))} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
                        <CartesianGrid stroke="var(--line)" vertical={false} />
                        <XAxis dataKey="date" tickFormatter={shortDay} tick={axis} />
                        <YAxis domain={['dataMin - 100', 'dataMax + 100']} tick={axis} />
                        <Tooltip {...tip} />
                        <Line dataKey="tdee" name="Burned" stroke="var(--accent)" strokeWidth={2.5} isAnimationActive={false} />
                        <Line dataKey="target" name="Target" stroke="var(--text)" strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="pt-2 text-xs text-muted">The dashed line is your target.</p>
                </>
              )}
            </Card>
          </div>
        )}
      </Screen>
      {listing && <WeighIns weights={weights ?? []} onPick={setLogging} onClose={() => setListing(false)} />}
      {logging && <WeightSheet key={logging} day={logging} onClose={() => setLogging(null)} />}
    </>
  )
}

const signed = (kg: number) => `${kg < -0.005 ? '−' : '+'}${Math.abs(kg).toFixed(2)}`

/** "215 kcal under", or "on target" when the difference is too small to matter. */
function gap(diff: number, unit: string, close: number): string {
  return Math.abs(diff) <= close ? `${unit === 'kcal' ? 'calories' : 'protein'} on target` : `${fmt(Math.abs(diff))} ${unit} ${diff > 0 ? 'over' : 'under'}`
}

/** Three weeks of weigh-ins can't tell differences smaller than this apart, kg per week. */
const PACE_MARGIN = 0.2

function Pace({ pace, goal, early }: { pace: number; goal: number; early: boolean }) {
  const diff = pace - goal
  const onPace = Math.abs(diff) <= PACE_MARGIN
  const verdict = onPace ? 'On track for your goal'
    : goal === 0 ? (diff > 0 ? 'Going up, not holding' : 'Going down, not holding')
    : Math.sign(pace) !== Math.sign(goal) ? 'Moving away from your goal'
    : Math.abs(pace) > Math.abs(goal) ? 'Faster than your goal' : 'Slower than your goal'
  return (
    <p className="mt-2 text-sm text-muted">
      <b className={onPace ? 'text-good' : 'text-warn'}>{verdict}</b>
      {goal !== 0 && <> of <span className="tabular">{signed(goal)} kg a week</span></>}.
      {!onPace && early && ' In the first weeks part of the change is water and food, not muscle or fat.'}
    </p>
  )
}

type Weighed = { date: string; kg: number }

function WeighIns({ weights, onPick, onClose }: { weights: Weighed[]; onPick: (day: string) => void; onClose: () => void }) {
  const list = [...weights].sort((a, b) => b.date.localeCompare(a.date))
  return (
    <Sheet title="Weigh-ins" onClose={onClose}>
      <div className="divide-y divide-line px-4">
        {list.map((w) => (
          <button key={w.date} onClick={() => onPick(w.date)} className="flex min-h-13 w-full items-center justify-between text-left active:opacity-60">
            <span>{prettyDay(w.date)}</span>
            <span className="tabular">{fmt(w.kg, 2)} kg</span>
          </button>
        ))}
        {!list.length && <Empty>No weigh-ins yet.</Empty>}
      </div>
    </Sheet>
  )
}
