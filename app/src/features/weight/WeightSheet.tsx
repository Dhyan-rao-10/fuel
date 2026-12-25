import { useState } from 'react'
import { Button, NumberInput, Sheet } from '../../components/ui'
import { useTrend, useWeights } from '../../db/hooks'
import { deleteWithUndo, logWeight } from '../../lib/actions'
import { dayKey, prettyDay, weighInStreak } from '../../lib/dates'
import { fmt } from '../../lib/nutrients'
import { trendOn, weightProblem } from '../../lib/trend'

/** Log or correct a weigh-in, for any day. */
export function WeightSheet({ day, onClose }: { day: string; onClose: () => void }) {
  const weights = useWeights()
  return weights ? <Weigh day={day} weights={weights} onClose={onClose} /> : null
}

function Weigh({ day, weights, onClose }: { day: string; weights: { date: string; kg: number }[]; onClose: () => void }) {
  const [date, setDate] = useState(day)
  const saved = weights.find((w) => w.date === date)
  const [kg, setKg] = useState<number | undefined>(saved?.kg)
  const [problem, setProblem] = useState<string | null>(null)
  const trend = useTrend() ?? []
  const streak = weighInStreak(new Set(weights.map((w) => w.date)), date)
  const before = weights.filter((w) => w.date < date).sort((a, b) => b.date.localeCompare(a.date))[0]

  const submit = async () => {
    const p = weightProblem(kg, trendOn(trend, date))
    // An unlikely number needs a second tap on Save; an impossible one is refused.
    if (p && (p.sure || problem !== p.message)) return setProblem(p.message)
    await logWeight(date, kg!)
    onClose()
  }

  return (
    <Sheet
      title="Weight"
      size="auto"
      onClose={onClose}
      right={
        <label className="relative flex min-h-11 items-center rounded-full bg-surface px-4 font-medium">
          {prettyDay(date)}
          <input
            type="date"
            aria-label="Day"
            value={date}
            max={dayKey()}
            onChange={(e) => {
              if (!e.target.value) return
              setDate(e.target.value); setKg(weights.find((w) => w.date === e.target.value)?.kg); setProblem(null)
            }}
            onClick={(e) => { try { e.currentTarget.showPicker() } catch { /* opens by itself on iPhone */ } }}
            className="absolute inset-0 size-full opacity-0"
          />
        </label>
      }
      footer={
        <div className="flex gap-2">
          {saved && <Button variant="danger" onClick={async () => { await deleteWithUndo('weights', date, 'weigh-in'); onClose() }}>Delete</Button>}
          <Button className="flex-1" disabled={!kg} onClick={submit}>Save</Button>
        </div>
      }
    >
      <form className="px-4 pt-2 pb-2" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <div className="flex items-center justify-center gap-2">
          <NumberInput
            autoFocus
            aria-label="Weight in kg"
            value={kg}
            onChange={(v) => { setKg(v); setProblem(null) }}
            placeholder={before ? String(before.kg) : undefined}
            className="h-18 w-40 border-transparent bg-surface text-center text-4xl font-bold"
          />
          <span className="text-lg text-muted">kg</span>
        </div>
        <p className={problem ? 'pt-3 text-center text-sm text-warn' : 'pt-3 text-center text-sm text-muted'} role={problem ? 'alert' : undefined}>
          {problem ?? (before ? `${fmt(before.kg, 1)} kg ${prettyDay(before.date).toLowerCase().replace(/^\w+ \d.*/, () => `on ${prettyDay(before.date)}`)}${streak > 1 ? ` · ${streak} days in a row` : ''}` : 'Best after waking up, before you eat.')}
        </p>
        <button type="submit" hidden />
      </form>
    </Sheet>
  )
}
