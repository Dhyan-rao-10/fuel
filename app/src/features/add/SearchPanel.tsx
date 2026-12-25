import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, type ReactNode } from 'react'
import { IconPlus, IconSearch } from '../../components/icons'
import { Empty, IconButton, Input, Skeleton } from '../../components/ui'
import { alive, db, MEALS, type Food, type Meal, type SavedMeal } from '../../db/db'
import type { Amount } from '../../lib/actions'
import { searchFoods } from '../../lib/foodIndex'
import { shownAmount, shownName, tidyPortion } from '../../lib/names'
import { fmt, scale } from '../../lib/nutrients'
import { usualPortion } from '../../lib/portions'
import { foodHistory, foodKey, type FoodHistory, type LoggedFood } from '../../lib/recents'

/** One food in a list: short name, what sets it apart, calories, and + when it can be added as it is. */
export function FoodRow({ food, onClick, detail, grams, onAdd }: { food: Food; onClick: () => void; detail?: string; grams?: number; onAdd?: () => void }) {
  const p = usualPortion(food)
  const n = scale(food.per100, grams ?? p?.grams ?? 100)
  const shown = shownName(food)
  return (
    <div className="flex items-center">
      <button onClick={onClick} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2.5 text-left active:opacity-60">
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2">{shown.name}</span>
          <span className="block truncate text-xs text-muted">{[detail ?? (p ? tidyPortion(p.label) : '100 g'), food.brand, shown.detail].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="tabular shrink-0">{fmt(n.kcal)}<span className="text-xs text-muted"> kcal</span></span>
      </button>
      {onAdd && <IconButton tone="soft" className="ml-3" label={`Add ${detail ?? ''} ${shown.name}`} onClick={onAdd}><IconPlus /></IconButton>}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="pt-4">
      <h3 className="pb-1 text-sm text-muted">{title}</h3>
      <div className="divide-y divide-line border-t border-line">{children}</div>
    </section>
  )
}

const wordsOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2)
/** "2 eggs, dal and rice": a whole meal for the AI, not the name of one food. */
const isSentence = (q: string) => /[,\n+]|\b(and|with)\b/i.test(q) || q.trim().split(/\s+/).length > 4
/** "2 bananas", "100 g paneer": the food without its amount. */
const withoutAmount = (q: string) => {
  const food = q.replace(/^\s*\d+(\.\d+)?\s*(g|gm|grams?|ml|kg)?\s+(of\s+)?/i, '').trim()
  return food === q.trim() ? food : food.replace(/([a-z]{2}[^s\W])s$/i, '$1') // "2 eggs" is looking for "egg"
}

/**
 * Foods to pick from. With no text: your usual foods for the meal, saved meals, favourites and recent
 * foods. With text: foods you've had that match, then everything else.
 */
export function FoodList({ q, onPick, onLogMeal, onAgain, meal, after, grams }: {
  q: string
  /** Show every food at this weight instead of its usual portion. */
  grams?: number
  /** `last`: how much of it you had last time, if you have. */
  onPick: (f: Food, last?: Amount) => void
  onLogMeal?: (m: SavedMeal) => void
  /** Add a food again with last time's amount. Without it (choosing a match or an ingredient) there is no +. */
  onAgain?: (l: LoggedFood) => void
  /** Puts what you usually have at this meal first. */
  meal?: Meal
  /** Shown under the list, or between your foods and all foods when you've typed a whole meal. */
  after?: ReactNode
}) {
  const text = q.trim()
  const sentence = isSentence(text)
  const [searchAll, setSearchAll] = useState('')
  const wanted = sentence && searchAll !== text ? '' : withoutAmount(text)
  const [found, setFound] = useState<{ q: string; foods: Food[]; error?: string } | null>(null)

  useEffect(() => {
    if (!wanted) return
    let cancelled = false
    const t = setTimeout(() => {
      searchFoods(wanted)
        .then((h) => { if (!cancelled) setFound({ q: wanted, foods: h.map((x) => x.food) }) })
        .catch(() => { if (!cancelled) setFound({ q: wanted, foods: [], error: "Couldn't search just now. Try again." }) })
    }, 150)
    return () => { cancelled = true; clearTimeout(t) }
  }, [wanted])

  const favorites = useLiveQuery(async () => (await db.favorites.toArray()).filter(alive).map((f) => f.food), [])
  const meals = useLiveQuery(async () => (onLogMeal ? (await db.meals.toArray()).filter(alive) : []), [!!onLogMeal])
  // Read once, not live: re-sorting after each + would put a different food under your next tap.
  const [history, setHistory] = useState<FoodHistory | null>(null)
  useEffect(() => {
    let cancelled = false
    void foodHistory(meal).then((h) => { if (!cancelled) setHistory(h) })
    return () => { cancelled = true }
  }, [meal])

  const eaten = (item: LoggedFood) => (
    <FoodRow
      key={foodKey(item.food)}
      food={item.food}
      grams={grams ?? item.amount.grams}
      detail={grams ? `${fmt(grams)} g` : shownAmount(item.food, item.amount)}
      onClick={() => onPick(item.food, item.amount)}
      onAdd={onAgain && (() => onAgain(item))}
    />
  )
  const plain = (food: Food) => {
    const item = history?.last.get(foodKey(food))
    return item && onAgain ? eaten({ ...item, food }) : <FoodRow key={food.id} food={food} grams={grams} detail={grams ? `${fmt(grams)} g` : undefined} onClick={() => onPick(food)} />
  }
  const mealRow = (m: SavedMeal) => {
    const kcal = m.items.reduce((s, i) => s + (scale(i.food.per100, i.grams).kcal ?? 0), 0)
    return (
      <div key={m.id} className="flex min-h-16 items-center gap-3 py-2.5">
        <span className="min-w-0 flex-1">
          <span className="block truncate">{m.name}</span>
          <span className="block text-xs text-muted">Saved meal · {m.items.length} food{m.items.length === 1 ? '' : 's'}</span>
        </span>
        <span className="tabular">{fmt(kcal)}<span className="text-xs text-muted"> kcal</span></span>
        <IconButton tone="soft" label={`Add ${m.name}`} onClick={() => onLogMeal?.(m)}><IconPlus /></IconButton>
      </div>
    )
  }

  // An AI estimate or quick add is only useful to add again, not as a match or an ingredient.
  const pickable = (l: LoggedFood) => !!onAgain || (l.food.source !== 'ai' && l.food.source !== 'quick')
  const usual = history?.usual.filter(pickable) ?? []
  const recent = history?.recent.filter(pickable) ?? []

  if (!history) return <Skeleton rows={4} />

  if (!text) {
    // A favourite that's already in your usual foods isn't shown twice.
    const listed = new Set(usual.map((l) => foodKey(l.food)))
    const stars = (favorites ?? []).filter((f) => !listed.has(foodKey(f)))
    stars.forEach((f) => listed.add(foodKey(f)))
    const rest = recent.filter((l) => !listed.has(foodKey(l.food)))
    return (
      <>
        {usual.length > 0 && meal && <Section title={`Usual for ${MEALS.find((m) => m.id === meal)!.label.toLowerCase()}`}>{usual.map(eaten)}</Section>}
        {!!meals?.length && <Section title="Saved meals">{meals.map(mealRow)}</Section>}
        {stars.length > 0 && <Section title="Favourites">{stars.map(plain)}</Section>}
        {after}
        {rest.length > 0 && <Section title="Recent">{rest.map(eaten)}</Section>}
        {!usual.length && !meals?.length && !stars.length && !rest.length && <Empty>Foods you add will show up here.</Empty>}
      </>
    )
  }

  const words = wordsOf(text)
  const names = (l: LoggedFood) => new Set(wordsOf(`${shownName(l.food).name} ${l.food.name} ${l.food.brand ?? ''}`))
  const startsLike = (set: Set<string>, w: string) => [...set].some((x) => x.startsWith(w) || (w.length > 3 && w === `${x}s`))
  const mine = [...history.last.values()].filter(pickable)
    .map((l) => ({ l, n: words.filter((w) => startsLike(names(l), w)).length }))
    .filter((x) => x.n > 0 && (sentence || x.n === words.length))
    .sort((a, b) => b.n - a.n).slice(0, sentence ? 6 : 8).map((x) => x.l)
  const foundMeals = (meals ?? []).filter((m) => words.length && words.every((w) => m.name.toLowerCase().includes(w)))
  const shown = new Set(mine.map((l) => foodKey(l.food)))
  const current = found?.q === wanted ? found : null
  // Two entries that would look exactly the same in the list are shown once.
  const looks = new Set<string>()
  const others = ((current ?? found)?.foods ?? []).filter((f) => {
    const { name, detail } = shownName(f)
    const look = [name, detail, f.brand, Math.round((f.per100.kcal ?? 0) / 10)].join('|')
    return !shown.has(foodKey(f)) && !looks.has(look) && looks.add(look)
  })

  return (
    <>
      {(mine.length > 0 || foundMeals.length > 0) && <Section title="Foods you've had">{foundMeals.map(mealRow)}{mine.map(eaten)}</Section>}
      {sentence && !wanted ? (
        <div className="space-y-2 pt-4">
          <button onClick={() => setSearchAll(text)} className="min-h-14 w-full rounded-2xl bg-surface px-4 text-left active:bg-surface-2">Search all foods for this</button>
          {after}
        </div>
      ) : (
        <>
          {after && <div className="pt-4">{after}</div>}
          {current?.error ? <Empty>{current.error}</Empty>
            : others.length > 0 ? <Section title={mine.length ? 'More foods' : 'All foods'}>{others.map(plain)}</Section>
            : !current && wanted ? <Skeleton />
            : !mine.length && !foundMeals.length && <Empty>No match. Try a simpler word.</Empty>}
        </>
      )}
    </>
  )
}

/** A search box over the list, for choosing one food. */
export function SearchPanel({ onPick, autoFocus, action, grams }: { grams?: number; onPick: (f: Food, last?: Amount) => void; autoFocus?: boolean; action?: ReactNode }) {
  const [q, setQ] = useState('')
  return (
    <div className="px-4 pb-4">
      <div className="sticky top-0 z-10 flex gap-1 bg-bg pt-1 pb-2">
        <div className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted"><IconSearch /></span>
          <Input autoFocus={autoFocus} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search foods" aria-label="Search foods" className="pl-11" type="search" enterKeyHint="search" />
        </div>
        {action}
      </div>
      <FoodList q={q} grams={grams} onPick={onPick} />
    </div>
  )
}
