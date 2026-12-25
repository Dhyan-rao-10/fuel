import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState, type ReactNode } from 'react'
import { IconBarcode, IconSearch, IconStar } from '../../components/icons'
import { LeftAfter } from '../../components/LeftAfter'
import { Button, Group, IconButton, PillSelect, Row, Sheet, Stepper } from '../../components/ui'
import { alive, db, MEALS, type Food, type Meal } from '../../db/db'
import { toggleFavorite, type Amount } from '../../lib/actions'
import { shownName, SOURCE_NAME, tidyPortion } from '../../lib/names'
import { fmt, fmtAuto, MICROS, NUTRIENT_INFO, scale } from '../../lib/nutrients'
import { mlUnit, usualPortion } from '../../lib/portions'

const GRAM = { label: 'g', grams: 1 }

/** Portions you'd have half of. Eggs, rotis and bananas go up one at a time. */
const HALVES = /\b(katori|cup|bowl|plate|serving|glass|scoop|tbsp|tsp|recipe)\b/i

/** Pick an amount of a food and see its nutrition. Used for adding, editing and recipe ingredients. */
export function FoodDetail({ food, initial, meal, onMealChange, submitLabel = 'Add', onSubmit, onDelete, deleteLabel = 'Delete', onClose, onSwap, children, day }: {
  food: Food
  initial?: Amount
  meal?: Meal
  onMealChange?: (m: Meal) => void
  submitLabel?: string
  onSubmit: (a: Amount) => void | Promise<void>
  onDelete?: () => void
  deleteLabel?: string
  onClose: () => void
  /** Offers to change which food this is, keeping the amount. */
  onSwap?: (how: 'scan' | 'search', grams: number) => void
  /** Shown above the "wrong food" rows. */
  children?: ReactNode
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
    ? portions.find((p) => p.label === initial.portionLabel)
      // Kept from the AI as "1 katori (150 g)": the same portion, with its weight in the name.
      ?? portions.find((p) => p !== GRAM && initial.portionLabel === `${p.label} (${fmt(p.grams)} g)`) ?? (food.source === 'quick' ? portions[0] : GRAM)
    : portions.find((p) => p.label === usualPortion(food)?.label) ?? portions[0]
  const [portionIdx, setPortionIdx] = useState(portions.indexOf(initialPortion))
  const portion = portions[portionIdx] ?? GRAM
  const byWeight = portion === GRAM || portion.label === 'ml'
  const [qty, setQty] = useState<number | undefined>(
    initial ? (portion === GRAM ? Math.round(initial.grams) : initial.qty) : byWeight ? 100 : 1,
  )
  const grams = (qty ?? 0) * portion.grams
  const n = scale(food.per100, grams)
  const [showMicros, setShowMicros] = useState(false)

  const fav = useLiveQuery(async () => alive(await db.favorites.get(food.id)), [food.id])
  const canFavorite = food.source !== 'ai' && food.source !== 'quick'
  const shown = shownName(food)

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

  const unitName = (i: number) => {
    const p = portions[i]
    if (food.source === 'quick') return 'as added'
    if (p === GRAM) return 'grams'
    if (p.label === 'ml') return 'ml'
    const label = tidyPortion(p.label)
    return /\d\s*(g|ml)\)$/.test(label) ? label : `${label} (${fmt(p.grams)} g)`
  }

  return (
    <Sheet
      title={shown.name}
      size="auto"
      onClose={onClose}
      right={canFavorite && (
        <IconButton label={fav ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={!!fav} onClick={() => toggleFavorite(food)} className={fav ? 'text-warn' : undefined}>
          <IconStar filled={!!fav} />
        </IconButton>
      )}
      footer={
        <div className="space-y-3">
          {day && <LeftAfter date={day.date} replacing={day.replacing} kcal={n.kcal ?? 0} protein={n.protein ?? 0} />}
          <div className="flex gap-2">
            {onDelete && <Button variant="danger" onClick={onDelete}>{deleteLabel}</Button>}
            <Button className="flex-1" onClick={() => submit()} disabled={!qty || qty <= 0 || busy}>{submitLabel}</Button>
          </div>
        </div>
      }
    >
      <div className="px-4 pb-2">
        <p className="text-sm text-muted">{[food.brand, shown.detail, SOURCE_NAME[food.source]].filter(Boolean).join(' · ')}</p>

        <div className="tabular flex flex-wrap items-baseline gap-x-3 pt-4 pb-4">
          <span><b className="text-2xl font-bold">{fmt(n.kcal)}</b> kcal</span>
          <span className="text-sm text-muted">Protein {fmt(n.protein)} g · Carbs {fmt(n.carbs)} g · Fat {fmt(n.fat)} g</span>
        </div>

        <Stepper label="Amount" value={qty} onChange={setQty} step={byWeight ? (grams > 40 ? 10 : 5) : HALVES.test(portion.label) ? 0.5 : 1} />
        <div className="flex flex-wrap gap-2 pt-2">
          <PillSelect
            label="Unit"
            value={String(portionIdx)}
            options={portions.map((_, i) => ({ value: String(i), label: unitName(i) }))}
            onChange={(v) => {
              const next = portions[Number(v)]
              // keep the same grams when switching units where sensible
              setQty(next === GRAM ? Math.round(grams) || 100 : grams > 0 ? Math.round((grams / next.grams) * 4) / 4 || 1 : 1)
              setPortionIdx(Number(v))
            }}
          />
          {meal && onMealChange && <PillSelect label="Meal" value={meal} onChange={onMealChange} options={MEALS.map((m) => ({ value: m.id, label: m.label }))} />}
          {!byWeight && food.source !== 'quick' && qty !== 1 && <span className="tabular self-center text-sm text-muted">{fmt(grams)} g in all</span>}
        </div>

        {children}

        {onSwap && (
          <Group title="Wrong food?">
            <Row icon={<IconSearch />} title="Pick another" onClick={() => onSwap('search', grams)} />
            <Row icon={<IconBarcode />} title="Scan the pack" onClick={() => onSwap('scan', grams)} />
          </Group>
        )}

        {food.source !== 'quick' && (
          <Group>
            <button aria-expanded={showMicros} onClick={() => setShowMicros((s) => !s)} className="flex min-h-14 w-full items-center px-4 text-left active:bg-surface-2">
              {showMicros ? 'Hide' : 'Show'} fibre, vitamins and minerals
            </button>
            {showMicros && MICROS.map((k) => (
              <div key={k} className="flex justify-between px-4 py-2.5 text-sm">
                <span>{NUTRIENT_INFO[k].label}</span>
                <span className="tabular text-muted">{n[k] == null ? 'not known' : `${fmtAuto(n[k])} ${NUTRIENT_INFO[k].unit}`}</span>
              </div>
            ))}
          </Group>
        )}
      </div>
    </Sheet>
  )
}
