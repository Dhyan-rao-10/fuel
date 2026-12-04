import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts'
import { Button, Card, Field, Input, NumberInput, Segmented, Sheet } from '../../components/ui'
import { alive, db } from '../../db/db'
import { entryNutrients, useIntakeHistory, useTargets, useTrend } from '../../db/hooks'
import { logWeight } from '../../lib/actions'
import { addDays, dayKey, dayRange, shortDay } from '../../lib/dates'
import { fmt } from '../../lib/nutrients'

type Range = 30 | 90 | 365

const axis = { fontSize: 11, fill: 'var(--muted)' }

export function Progress() {
  const [range, setRange] = useState<Range>(30)
  const [logging, setLogging] = useState(false)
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
      return { date: d, kcal: Math.round(n.kcal), protein: Math.round(n.protein), logged: list.length > 0 }
    })
  }, [history])

  const logged = intakeData.filter((d) => d.logged)
  const avgKcal = logged.length ? logged.reduce((s, d) => s + d.kcal, 0) / logged.length : undefined
  const avgProtein = logged.length ? logged.reduce((s, d) => s + d.protein, 0) / logged.length : undefined

  const latest = trend?.at(-1)
  const weekAgo = trend && trend.length > 7 ? trend[trend.length - 8].trend : undefined
  const weeklyChange = latest && weekAgo != null ? latest.trend - weekAgo : undefined

  return (
    <div className="space-y-4 px-4 pb-6">
      <header className="flex items-center justify-between pt-2">
        <h1 className="text-2xl font-semibold">Progress</h1>
        <Button variant="ghost" className="h-9 px-2" onClick={() => setLogging(true)}>Log weight</Button>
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
          {weeklyChange != null && (
            <div className="text-right text-sm">
              <div className="tabular">{weeklyChange >= 0 ? '+' : ''}{fmt(weeklyChange, 2)} kg</div>
              <div className="text-muted">last 7 days</div>
            </div>
          )}
        </div>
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
      </Card>

      <Card>
        <div className="flex items-end justify-between">
          <div>
            <div className="text-sm text-muted">Average intake (logged days)</div>
            <div className="tabular text-2xl font-semibold">{avgKcal != null ? `${fmt(avgKcal)} kcal` : '–'}</div>
          </div>
          <div className="tabular text-right text-sm">
            <div>{avgProtein != null ? `${fmt(avgProtein)} g protein` : ''}</div>
            <div className="text-muted">{logged.length} of {intakeData.length} days logged</div>
          </div>
        </div>
        <div className="mt-3 h-44">
          <ResponsiveContainer>
            <BarChart data={intakeData} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="date" tickFormatter={shortDay} tick={axis} minTickGap={24} />
              <YAxis tick={axis} />
              <Tooltip
                contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12 }}
                labelFormatter={(l) => shortDay(String(l))}
                formatter={(v) => [`${fmt(Number(v))} kcal`, 'Eaten']}
                cursor={{ fill: 'var(--surface-2)' }}
              />
              {current && <ReferenceLine y={current.targets.kcal} stroke="var(--accent)" strokeDasharray="4 4" />}
              <Bar dataKey="kcal" fill="var(--carbs)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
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

      {logging && <WeightSheet onClose={() => setLogging(false)} />}
    </div>
  )
}

function WeightSheet({ onClose }: { onClose: () => void }) {
  const [date, setDate] = useState(dayKey())
  const [kg, setKg] = useState<number>()
  return (
    <Sheet
      title="Log weight"
      onClose={onClose}
      footer={<Button className="w-full" disabled={!kg || kg < 20 || kg > 400 || !date} onClick={async () => { await logWeight(date, kg!); onClose() }}>Save</Button>}
    >
      <div className="space-y-4 p-4">
        <Field label="Date"><Input type="date" value={date} max={dayKey()} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Weight (kg)"><NumberInput autoFocus value={kg} onChange={setKg} /></Field>
      </div>
    </Sheet>
  )
}
