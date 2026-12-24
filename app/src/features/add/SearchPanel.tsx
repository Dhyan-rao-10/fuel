import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { IconPlus, IconSearch } from '../../components/icons'
import { Empty, Input, SourceTag, Spinner } from '../../components/ui'
import { alive, db, MEALS, type Food, type Meal, type SavedMeal } from '../../db/db'
import { describeAmount, type Amount } from '../../lib/actions'
import { searchFoods, type SearchHit } from '../../lib/foodIndex'
import { fmt, scale } from '../../lib/nutrients'
import { foodHistory, foodKey, type FoodHistory, type LoggedFood } from '../../lib/recents'

export function FoodRow({ food, onClick, detail, grams }: { food: Food; onClick: () => void; detail?: string; grams?: number }) {
  const p = food.portions[0]
  const n = scale(food.per100, grams ?? p?.grams ?? 100)
  return (
    <button onClick={onClick} className="flex w-full min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left active:bg-surface">
      <div className="min-w-0 flex-1">
        <div className="truncate">{food.name}</div>
        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted">
          <SourceTag source={food.source} />
          <span className="truncate">{detail ?? (p ? p.label : '100 g')}{food.brand ? ` · ${food.brand}` : ''}</span>
        </div>
      </div>
      <div className="tabular text-right text-sm">
        <div>{fmt(n.kcal)}</div>
        <div className="text-xs text-muted">kcal</div>
      </div>
    </button>
  )
}

/** A food you've logged before, with last time's amount. The + logs exactly that again. */
function AgainRow({ item, onPick, onAgain }: { item: LoggedFood; onPick: (f: Food, a: Amount) => void; onAgain: (l: LoggedFood) => void }) {
  return (
    <div className="flex items-center">
      <FoodRow food={item.food} grams={item.amount.grams} detail={describeAmount(item.amount)} onClick={() => onPick(item.food, item.amount)} />
      <button
        className="flex shrink-0 items-center self-stretch pr-4 pl-1 text-accent"
        onClick={() => onAgain(item)}
        aria-label={`Add ${describeAmount(item.amount)} of ${item.food.name}`}
      >
        <span className="rounded-full bg-accent-soft p-1.5"><IconPlus /></span>
      </button>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="px-4 pt-4 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <div className="divide-y divide-line">{children}</div>
    </section>
  )
}

export function SearchPanel({ onPick, onLogMeal, onAgain, meal, autoFocus }: {
  /** `last`: how much of it you logged last time, if you have. */
  onPick: (f: Food, last?: Amount) => void
  onLogMeal?: (m: SavedMeal) => void
  /** Log a food again with last time's amount. Without it (choosing a match or an ingredient) there is no +. */
  onAgain?: (l: LoggedFood) => void
  /** Puts what you usually have at this meal first. */
  meal?: Meal
  autoFocus?: boolean
}) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onQuery = (next: string) => {
    setQ(next)
    if (next.trim()) setLoading(true)
    else { setHits(null); setLoading(false) }
  }

  useEffect(() => {
    if (!q.trim()) return
    let cancelled = false
    const t = setTimeout(() => {
      searchFoods(q)
        .then((h) => { if (!cancelled) { setHits(h); setError(null) } })
        .catch((e) => !cancelled && setError(String(e.message ?? e)))
        .finally(() => !cancelled && setLoading(false))
    }, 150)
    return () => { cancelled = true; clearTimeout(t) }
  }, [q])

  const favorites = useLiveQuery(async () => (await db.favorites.toArray()).filter(alive).map((f) => f.food), [])
  // Read once, not live: re-sorting after each + would put a different food under your next tap.
  const [history, setHistory] = useState<FoodHistory | null>(null)
  useEffect(() => {
    let cancelled = false
    void foodHistory(meal).then((h) => { if (!cancelled) setHistory(h) })
    return () => { cancelled = true }
  }, [meal])
  // An AI estimate or quick add is only useful to log again, not as a match or an ingredient.
  const pickable = (l: LoggedFood) => !!onAgain || (l.food.source !== 'ai' && l.food.source !== 'quick')
  const usual = history?.usual.filter(pickable) ?? []
  const recents = history?.recent.filter(pickable) ?? []
  const row = (food: Food, item = history?.last.get(foodKey(food))) => (item && onAgain
    ? <AgainRow key={food.id} item={{ ...item, food }} onPick={onPick} onAgain={onAgain} />
    : <FoodRow key={food.id} food={food} onClick={() => onPick(food)} />)
  const meals = useLiveQuery(async () => (onLogMeal ? (await db.meals.toArray()).filter(alive) : []), [!!onLogMeal])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const foundMeals = words.length ? (meals ?? []).filter((m) => words.every((w) => m.name.toLowerCase().includes(w))) : []
  const mealRow = (m: SavedMeal) => (
    <button key={m.id} onClick={() => onLogMeal?.(m)} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface">
      <div className="min-w-0 flex-1">
        <div className="truncate">{m.name}</div>
        <div className="text-xs text-muted">Saved meal · {m.items.length} item{m.items.length === 1 ? '' : 's'}</div>
      </div>
      <div className="tabular text-sm">{fmt(m.items.reduce((s, i) => s + (scale(i.food.per100, i.grams).kcal ?? 0), 0))} kcal</div>
    </button>
  )

  return (
    <div>
      <div className="sticky top-0 z-10 bg-bg px-4 pt-3 pb-2">
        <div className="relative">
          <span className="pointer-events-none absolute top-2.5 left-3 text-muted"><IconSearch /></span>
          <Input
            autoFocus={autoFocus}
            value={q}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Search: roti, paneer, egg, oats…"
            className="pl-11"
            type="search"
            enterKeyHint="search"
          />
          {loading && <Spinner className="absolute top-3 right-3 text-muted" />}
        </div>
      </div>

      {error && <p className="px-4 text-sm text-bad">{error}</p>}

      {hits ? (
        hits.length || foundMeals.length ? (
          <div className="divide-y divide-line">
            {foundMeals.map(mealRow)}
            {hits.map((h) => row(h.food))}
          </div>
        ) : (
          !loading && <Empty>Nothing found. Try a simpler word, or use Describe to let the AI estimate it.</Empty>
        )
      ) : (
        <>
          {usual.length > 0 && meal && (
            <Section title={`Usual ${MEALS.find((m) => m.id === meal)!.label}`}>{usual.map((l) => row(l.food, l))}</Section>
          )}
          {!!meals?.length && <Section title="Saved meals">{meals.map(mealRow)}</Section>}
          {!!favorites?.length && <Section title="Favourites">{favorites.map((f) => row(f))}</Section>}
          {recents.length > 0 && <Section title="Recent">{recents.map((l) => row(l.food, l))}</Section>}
          {history && !favorites?.length && !recents.length && !usual.length && !meals?.length && (
            <Empty>Search over 8,000 foods, including 850+ Indian dishes. Your favourites and recent foods will show here.</Empty>
          )}
        </>
      )}
    </div>
  )
}
