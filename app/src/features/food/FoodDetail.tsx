import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { IconBarcode, IconSearch, IconStar } from '../../components/icons'
import { LeftAfter } from '../../components/LeftAfter'
import { Button, Card, MacroBar, NumberInput, QuickAdjust, Segmented, Sheet, SourceTag } from '../../components/ui'
import { cx } from '../../lib/cx'
import { alive, db, MEALS, type Food, type Meal } from '../../db/db'
import { toggleFavorite, type Amount } from '../../lib/actions'
import { fmt, fmtAuto, MICROS, NUTRIENT_INFO, scale } from '../../lib/nutrients'
import { mlUnit } from '../../lib/portions'

const GRAM = { label: 'g', grams: 1 }

/** Pick an amount of a food and see its nutrition. Used for logging, editing and recipe ingredients. */
export function FoodDetail({ food, initial, meal, onMealChange, submitLabel = 'Add', onSubmit, onDelete, onClose, onSwap, note, day }: {
  food: Food
  initial?: Amount
  meal?: Meal
  onMealChange?: (m: Meal) => void
  submitLabel?: string
  onSubmit: (a: Amount) => void | Promise<void>
  onDelete?: () => void
  onClose: () => void
  /** Offers to change which food this is, keeping the amount. */
  onSwap?: (how: 'scan' | 'search', grams: number) => void
  note?: string
  /** The day it's logged to, and the entry being edited, to show what that leaves of the day's targets. */
  day?: { date: string; replacing?: string }
}) {
  const portions = useMemo(() => {
    const list = food.portions.filter((p) => p.grams > 0)
    // A quick add has no weight: its amount is "the whole thing", not 100 g.
    if (food.source === 'quick') return [{ label: 'quick add', grams: 100 }]
    const ml = mlUnit(list)
    return [...list, ...(ml ? [ml] : []), GRAM]
  }, [food])

  const initialPortion = initial
    ? portions.find((p) => p.label === initial.portionLabel) ?? GRAM
    : portions[0]
  const [portionIdx, setPortionIdx] = useState(portions.indexOf(initialPortion))
  const portion = portions[portionIdx] ?? GRAM
  const [qty, setQty] = useState<number | undefined>(
    initial ? (portion === GRAM ? initial.grams : initial.qty) : portion === GRAM ? 100 : 1,
  )
  const grams = (qty ?? 0) * portion.grams
  const n = scale(food.per100, grams)
  const [showMicros, setShowMicros] = useState(false)

  const fav = useLiveQuery(async () => alive(await db.favorites.get(food.id)), [food.id])
  const canFavorite = food.source !== 'ai' && food.source !== 'quick'

  // Guards against a double tap logging the food twice while the first save is in flight.
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!qty || qty <= 0 || busy) return
    setBusy(true)
    try {
      await onSubmit({ grams, qty, portionLabel: portion === GRAM ? 'g' : portion.label })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      title={food.brand ?? 'Food'}
      onClose={onClose}
      right={canFavorite && (
        <button onClick={() => toggleFavorite(food)} className={cx('p-2', fav ? 'text-carbs' : 'text-muted')} aria-label="Favourite">
          <IconStar filled={!!fav} />
        </button>
      )}
      footer={
        <div className="flex gap-2">
          {onDelete && <Button variant="danger" onClick={onDelete}>Delete</Button>}
          <Button className="flex-1" onClick={() => submit()} disabled={!qty || qty <= 0 || busy}>{submitLabel}</Button>
        </div>
      }
    >
      <div className="space-y-4 p-4">
        <div>
          <h1 className="text-xl leading-tight font-semibold">{food.name}</h1>
          <div className="mt-1 flex items-center gap-2 text-sm text-muted">
            <SourceTag source={food.source} />
            {food.source !== 'quick' && <span>{fmt(food.per100.kcal)} kcal / 100 g</span>}
          </div>
        </div>

        {note && <p className="rounded-xl bg-accent-soft p-3 text-sm">{note}</p>}
        {onSwap && (
          <div>
            <p className="mb-1.5 text-sm text-muted">Not exactly what you had?</p>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => onSwap('scan', grams)}><IconBarcode /> Scan barcode</Button>
              <Button variant="secondary" className="flex-1" onClick={() => onSwap('search', grams)}><IconSearch /> Search</Button>
            </div>
          </div>
        )}

        {meal && onMealChange && (
          <Segmented value={meal} onChange={onMealChange} options={MEALS.map((m) => ({ value: m.id, label: m.label }))} />
        )}

        <div className="flex gap-2">
          <NumberInput value={qty} onChange={setQty} className="w-24 text-center text-lg" aria-label="Amount" />
          <select
            className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-bg px-3"
            value={portionIdx}
            onChange={(e) => {
              const next = portions[Number(e.target.value)]
              // keep the same grams when switching units where sensible
              setQty(next === GRAM ? Math.round(grams) || 100 : grams > 0 ? Math.round((grams / next.grams) * 4) / 4 || 1 : 1)
              setPortionIdx(Number(e.target.value))
            }}
          >
            {portions.map((p, i) => (
              <option key={i} value={i}>{food.source === 'quick' ? 'as added' : p === GRAM ? 'grams' : p.label === 'ml' ? 'ml' : `${p.label} (${fmt(p.grams)} g)`}</option>
            ))}
          </select>
        </div>
        {portion !== GRAM && food.source !== 'quick' && <p className="-mt-2 text-sm text-muted">= {fmt(grams)} g</p>}
        <QuickAdjust value={qty} onChange={setQty} grams={portion === GRAM || portion.label === 'ml'} unit={portion.label === 'ml' ? 'ml' : 'g'} />

        <Card>
          <div className="flex items-baseline justify-between">
            <span className="text-muted">Calories</span>
            <span className="tabular text-2xl font-semibold">{fmt(n.kcal)}</span>
          </div>
          <div className="mt-3 flex gap-3">
            <MacroBar label="Protein" value={n.protein ?? 0} color="var(--protein)" />
            <MacroBar label="Carbs" value={n.carbs ?? 0} color="var(--carbs)" />
            <MacroBar label="Fat" value={n.fat ?? 0} color="var(--fat)" />
          </div>
        </Card>

        {day && <LeftAfter date={day.date} replacing={day.replacing} kcal={n.kcal ?? 0} protein={n.protein ?? 0} />}

        <button className="text-sm text-accent" onClick={() => setShowMicros((s) => !s)}>
          {showMicros ? 'Hide' : 'Show'} fibre, vitamins and minerals
        </button>
        {showMicros && (
          <Card className="divide-y divide-line py-1">
            {MICROS.map((k) => (
              <div key={k} className="flex justify-between py-2 text-sm">
                <span className="text-muted">{NUTRIENT_INFO[k].label}</span>
                <span className="tabular">{n[k] == null ? 'no data' : `${fmtAuto(n[k])} ${NUTRIENT_INFO[k].unit}`}</span>
              </div>
            ))}
          </Card>
        )}
      </div>
    </Sheet>
  )
}
