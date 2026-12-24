import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts'
import { Button, Card, Empty, Field, Input, NumberInput, Segmented, Sheet } from '../../components/ui'
import { alive, db, SETTING } from '../../db/db'
import { entryNutrients, useIntakeHistory, useSetting, useTargets, useTrend, useWeights, type StoredProfile } from '../../db/hooks'
import { deleteWithUndo, logWeight } from '../../lib/actions'
import { addDays, dayKey, dayRange, prettyDay, shortDay } from '../../lib/dates'
import { fmt } from '../../lib/nutrients'
import { goalPace } from '../../lib/tdee'
import { trendOn, weeklyPace, weightProblem, type TrendPoint } from '../../lib/trend'

type Range = 30 | 90 | 365

const axis = { fontSize: 11, fill: 'var(--muted)' }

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
    <div className="space-y-4 px-4 pb-6">
      <header className="flex items-center justify-between pt-2">
        <h1 className="text-2xl font-semibold">Progress</h1>
        <Button variant="ghost" className="h-9 px-2" onClick={() => setLogging(dayKey())}>Log weight</Button>
      </header>
      <Segmented value={String(range) as `${Range}`} onChange={(v) => setRange(Number(v) as Range)} options={[
        { value: '30', label: '1 month' }, { value: '90', label: '3 months' }, { value: '365', label: '1 year' },
      ]} />

      <Card>
        <div className="flex items-end justify-between">
          <div>
            <div className="text-sm text-muted">Trend weight</div>
            <div className="tabular text-3xl font-semibold">{latest ? `${fmt(latest.trend, 1)} kg` : '–'}</div>
          </div>
          {pace != null && (
            <div className="text-right text-sm">
              <div className="tabular font-semibold">{signed(pace)} kg a week</div>
              <div className="text-muted">over the last 3 weeks</div>
            </div>
          )}
        </div>
        {pace != null && goal != null && weights && <Pace pace={pace} goal={goal} early={weights.length > 0 && trend!.length < 35} />}
        <div className="mt-3 h-52">
          {weightData.length > 1 ? (
            <ResponsiveContainer>
              <ComposedChart data={weightData} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDay} tick={axis} minTickGap={24} />
                <YAxis domain={['dataMin - 0.5', 'dataMax + 0.5']} tick={axis} tickFormatter={(v: number) => v.toFixed(1)} />
                <Tooltip
                  contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12 }}
                  labelFormatter={(l) => shortDay(String(l))}
                  formatter={(v, n) => [`${Number(v).toFixed(1)} kg`, n === 'trend' ? 'Trend' : 'Scale']}
                />
                <Scatter dataKey="kg" fill="var(--muted)" />
                <Line dataKey="trend" stroke="var(--accent)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <p className="pt-16 text-center text-sm text-muted">Weigh in each morning (after the loo, before food). The trend line ignores daily water swings.</p>
          )}
        </div>
        {!!weights?.length && <Button variant="ghost" className="mt-1 -mb-2 h-9 w-full" onClick={() => setListing(true)}>All weigh-ins</Button>}
      </Card>

      <Card>
        <div className="flex items-end justify-between">
          <div>
            <div className="text-sm text-muted">Average a day</div>
            <div className="tabular text-2xl font-semibold">{avgKcal != null ? `${fmt(avgKcal)} kcal` : '–'}</div>
          </div>
          <div className="tabular text-right text-sm">
            <div>{avgProtein != null ? `${fmt(avgProtein)} g protein` : ''}</div>
            <div className="text-muted">{logged.length} full day{logged.length === 1 ? '' : 's'}</div>
          </div>
        </div>
        {avgKcal != null && avgProtein != null && current && (
          <p className="mt-2 text-sm text-muted">
            Compared with today's target: {gap(avgKcal - current.targets.kcal, 'kcal', 50)}, {gap(avgProtein - current.targets.protein, 'g protein', 5)}.
          </p>
        )}
        <Segmented className="mt-3" value={show} onChange={setShow} options={[{ value: 'kcal', label: 'Calories' }, { value: 'protein', label: 'Protein' }]} />
        <div className="mt-3 h-44">
          <ResponsiveContainer>
            <BarChart data={chart} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="date" tickFormatter={shortDay} tick={axis} minTickGap={24} />
              <YAxis tick={axis} />
              <Tooltip
                contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12 }}
                labelFormatter={(l) => shortDay(String(l))}
                formatter={(v, n) => (Number(v) > 0 ? [`${fmt(Number(v))} ${show === 'kcal' ? 'kcal' : 'g'}`, n === 'full' ? 'Eaten' : 'Eaten (not a full day)'] : [])}
                cursor={{ fill: 'var(--surface-2)' }}
              />
              {target != null && <ReferenceLine y={target} ifOverflow="extendDomain" stroke="var(--accent)" strokeDasharray="4 4" />}
              <Bar dataKey="full" stackId="day" fill={show === 'kcal' ? 'var(--carbs)' : 'var(--protein)'} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="partial" stackId="day" fill="var(--muted)" fillOpacity={0.45} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        {chart.some((d) => d.partial > 0) && <p className="mt-2 text-xs text-muted">Grey: today, and days that weren't fully logged. They're left out of the averages.</p>}
      </Card>

      <Card>
        <div className="text-sm text-muted">Estimated expenditure</div>
        <div className="tabular text-2xl font-semibold">{current ? `${fmt(current.tdee)} kcal/day` : '–'}</div>
        <p className="mt-1 text-sm text-muted">
          Worked out weekly from what you eat and how your trend weight moves, so it already includes your gym sessions and daily activity.
        </p>
        {!!checkins?.length && (
          <div className="mt-3 h-36">
            <ResponsiveContainer>
              <ComposedChart data={checkins.map((c) => ({ date: c.date, tdee: c.tdee, target: c.targets.kcal }))} margin={{ top: 4, right: 4, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="date" tickFormatter={shortDay} tick={axis} />
                <YAxis domain={['dataMin - 100', 'dataMax + 100']} tick={axis} />
                <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12 }} labelFormatter={(l) => shortDay(String(l))} />
                <Line dataKey="tdee" name="Expenditure" stroke="var(--fat)" strokeWidth={2} isAnimationActive={false} />
                <Line dataKey="target" name="Target" stroke="var(--accent)" strokeDasharray="4 4" isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      {listing && <WeighIns weights={weights ?? []} onPick={setLogging} onClose={() => setListing(false)} />}
      {logging && <WeightSheet key={logging} day={logging} weights={weights ?? []} trend={trend ?? []} onClose={() => setLogging(null)} />}
    </div>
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
  const verdict = onPace ? 'On pace for your goal'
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
      <div className="divide-y divide-line">
        {list.map((w) => (
          <button key={w.date} onClick={() => onPick(w.date)} className="flex w-full items-center justify-between px-4 py-3 text-left active:bg-surface">
            <span>{prettyDay(w.date)}</span>
            <span className="tabular">{fmt(w.kg, 2)} kg</span>
          </button>
        ))}
        {!list.length && <Empty>No weigh-ins yet.</Empty>}
      </div>
    </Sheet>
  )
}

function WeightSheet({ day, weights, trend, onClose }: { day: string; weights: Weighed[]; trend: TrendPoint[]; onClose: () => void }) {
  const [date, setDate] = useState(day)
  const saved = weights.find((w) => w.date === date)
  const [kg, setKg] = useState<number | undefined>(saved?.kg)
  const [problem, setProblem] = useState<string | null>(null)
  const submit = async () => {
    const p = weightProblem(kg, trendOn(trend, date))
    if (p && (p.sure || problem !== p.message)) return setProblem(p.message)
    await logWeight(date, kg!)
    onClose()
  }
  return (
    <Sheet
      title={saved ? 'Edit weigh-in' : 'Log weight'}
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          {saved && <Button variant="danger" onClick={async () => { await deleteWithUndo('weights', date, 'weigh-in'); onClose() }}>Delete</Button>}
          <Button className="flex-1" disabled={!kg || !date} onClick={submit}>Save</Button>
        </div>
      }
    >
      <div className="space-y-4 p-4">
        <Field label="Date">
          <Input type="date" value={date} max={dayKey()} onChange={(e) => { setDate(e.target.value); setKg(weights.find((w) => w.date === e.target.value)?.kg); setProblem(null) }} />
        </Field>
        <Field label="Weight (kg)"><NumberInput autoFocus value={kg} onChange={setKg} /></Field>
        {problem && <p className="text-sm text-warn">{problem}</p>}
      </div>
    </Sheet>
  )
}
