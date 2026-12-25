import { totalsOf, useEntries, useTargets } from '../db/hooks'
import { dayKey } from '../lib/dates'
import { fmt } from '../lib/nutrients'

/** What a day's targets have left once this food is in, so you can judge the amount before adding it. */
export function LeftAfter({ date, kcal, protein, replacing }: {
  date: string
  kcal: number
  protein: number
  /** The entry being edited: it's already in the day's total. */
  replacing?: string
}) {
  const entries = useEntries(date)
  const current = useTargets()
  if (!entries || !current) return null
  const eaten = totalsOf(entries.filter((e) => e.id !== replacing)).values
  const k = current.targets.kcal - eaten.kcal - kcal
  const p = Math.round(current.targets.protein - eaten.protein - protein)
  return (
    <p className="tabular text-center text-sm text-muted">
      {k < 0 ? 'Puts you ' : 'Leaves '}
      <b className={k < 0 ? 'text-warn' : 'text-text'}>{fmt(Math.abs(k))} kcal{k < 0 && ' over'}</b>
      {p > 0 ? <>{k < 0 ? ', with ' : ' and '}{p} g protein{k < 0 && ' to go'}</> : ', protein done'}
      {date === dayKey() ? ' for today' : ' for that day'}
    </p>
  )
}
