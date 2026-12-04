import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { IconSearch } from '../../components/icons'
import { Empty, Input, SourceTag, Spinner } from '../../components/ui'
import { alive, db, type Food, type SavedMeal } from '../../db/db'
import { recentFoods } from '../../lib/actions'
import { searchFoods, type SearchHit } from '../../lib/foodIndex'
import { fmt, scale } from '../../lib/nutrients'

export function FoodRow({ food, onClick, detail }: { food: Food; onClick: () => void; detail?: string }) {
  const p = food.portions[0]
  const n = p ? scale(food.per100, p.grams) : food.per100
  return (
    <button onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface">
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="px-4 pt-4 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <div className="divide-y divide-line">{children}</div>
    </section>
  )
}

export function SearchPanel({ onPick, onLogMeal, autoFocus }: {
  onPick: (f: Food) => void
  onLogMeal?: (m: SavedMeal) => void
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
  const recents = useLiveQuery(() => recentFoods(), [])
  const meals = useLiveQuery(async () => (onLogMeal ? (await db.meals.toArray()).filter(alive) : []), [!!onLogMeal])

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
        hits.length ? (
          <div className="divide-y divide-line">
            {hits.map((h) => <FoodRow key={h.food.id} food={h.food} onClick={() => onPick(h.food)} />)}
          </div>
        ) : (
          !loading && <Empty>Nothing found. Try a simpler word, or use Describe to let the AI estimate it.</Empty>
        )
      ) : (
        <>
          {!!meals?.length && onLogMeal && (
            <Section title="Saved meals">
              {meals.map((m) => {
                const kcal = m.items.reduce((s, i) => s + (scale(i.food.per100, i.grams).kcal ?? 0), 0)
                return (
                  <button key={m.id} onClick={() => onLogMeal(m)} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface">
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{m.name}</div>
                      <div className="text-xs text-muted">{m.items.length} items</div>
                    </div>
                    <div className="tabular text-sm">{fmt(kcal)} kcal</div>
                  </button>
                )
              })}
            </Section>
          )}
          {!!favorites?.length && (
            <Section title="Favourites">
              {favorites.map((f) => <FoodRow key={f.id} food={f} onClick={() => onPick(f)} />)}
            </Section>
          )}
          {!!recents?.length && (
            <Section title="Recent">
              {recents.map((f) => <FoodRow key={f.id} food={f} onClick={() => onPick(f)} />)}
            </Section>
          )}
          {!favorites?.length && !recents?.length && !meals?.length && (
            <Empty>Search over 8,000 foods, including 850+ Indian dishes. Your favourites and recent foods will show here.</Empty>
          )}
        </>
      )}
    </div>
  )
}
