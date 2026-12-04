import MiniSearch from 'minisearch'
import { alive, db, type Food, type FoodSource } from '../db/db'
import { recipeToFood } from './recipes'
import { NUTRIENT_KEYS, type Nutrients } from './nutrients'

type Row = [string, string, FoodSource, (number | null)[], [string, number][], string, string?]
interface FoodsJson {
  v: number
  nutrients: string[]
  foods: Row[]
}

let loading: Promise<FoodDb> | null = null

export interface FoodDb {
  byId: Map<string, Food>
  /** Indian names for USDA staples ("toor dal" for pigeon peas), searched alongside the name. */
  aliases: Map<string, string>
  search: MiniSearch<{ id: string; name: string; category: string; aliases: string }>
}

/** Loads the bundled INDB + USDA database (precached by the service worker, so it works offline). */
export function loadFoodDb(): Promise<FoodDb> {
  loading ??= (async () => {
    const res = await fetch('/data/foods.json')
    if (!res.ok) throw new Error('Could not load the food database')
    const json = (await res.json()) as FoodsJson
    const keys = json.nutrients as (typeof NUTRIENT_KEYS)[number][]
    const byId = new Map<string, Food>()
    const aliases = new Map<string, string>()
    const docs = json.foods.map(([id, name, source, values, portions, category, alias = '']) => {
      const per100: Nutrients = {}
      values.forEach((v, i) => {
        if (v != null) per100[keys[i]] = v
      })
      byId.set(id, { id, name, source, per100, portions: portions.map(([label, grams]) => ({ label, grams })), category })
      if (alias) aliases.set(id, alias)
      return { id, name, category, aliases: alias }
    })
    const search = new MiniSearch({
      // Category is shown, not searched: "Vegetables and Vegetable Products" made every tomato match "vegetable".
      fields: ['name', 'aliases'],
      storeFields: [],
      // Typo tolerance only for longer words: on 4 letters it turned "rice" into "ripe" and "dice".
      searchOptions: { boost: { name: 3, aliases: 3 }, prefix: true, fuzzy: (term) => (term.length >= 5 ? 0.2 : false), combineWith: 'AND' },
    })
    search.addAll(docs)
    return { byId, aliases, search }
  })()
  loading.catch(() => (loading = null))
  return loading
}

/** Foods the user created (custom, label scans, recipes), searched alongside the bundled data. */
async function userFoods(): Promise<Food[]> {
  const [foods, recipes, scanned] = await Promise.all([db.foods.toArray(), db.recipes.toArray(), db.barcodeCache.toArray()])
  // Products you've scanned before are searchable by name too.
  const scannedFoods = scanned.flatMap((r) => (r.food ? [r.food] : []))
  return [...foods.filter(alive), ...recipes.filter(alive).map(recipeToFood), ...scannedFoods]
}

export interface SearchHit {
  food: Food
  score: number
}

/**
 * Ranks: the user's own foods first, then everyday staples, then Indian dishes slightly ahead of
 * USDA, then shorter names (USDA has long descriptive names like "Egg, whole, cooked, hard-boiled").
 */
export async function searchFoods(query: string, limit = 40): Promise<SearchHit[]> {
  const q = query.trim()
  if (!q) return []
  const [fdb, mine] = await Promise.all([loadFoodDb(), userFoods()])

  const userIndex = new MiniSearch({ fields: ['name', 'brand'], searchOptions: { prefix: true, fuzzy: 0.2, combineWith: 'AND' } })
  userIndex.addAll(mine.map((f) => ({ id: f.id, name: f.name, brand: f.brand ?? '' })))
  const mineById = new Map(mine.map((f) => [f.id, f]))
  const userHits = userIndex.search(q).map((r) => ({ food: mineById.get(r.id as string)!, score: r.score * 3 }))

  let dbResults = fdb.search.search(q)
  if (dbResults.length === 0) dbResults = fdb.search.search(q, { combineWith: 'OR' })
  const dbHits = dbResults.slice(0, 200).map((r) => {
    const food = fdb.byId.get(r.id as string)!
    const sourceBoost = food.source === 'indb' ? 1.3 : 1
    const lengthPenalty = 1 / (1 + food.name.length / 60)
    // Curated everyday staples ("curd" → plain yogurt, "banana" → raw banana) beat dishes and dips.
    const alias = fdb.aliases.get(food.id)
    const stapleBoost = alias && wordCoverage(q, food.name, alias) === 1 ? 2.5 : 1
    // Dal is logged cooked far more often than as dry pulses, unless you ask for raw.
    const rawPulse = /legume/i.test(food.category ?? '') && /\braw\b/i.test(food.name) && !/\b(raw|dry|uncooked)\b/i.test(q) ? 0.5 : 1
    return { food, score: r.score * sourceBoost * lengthPenalty * stapleBoost * rawPulse }
  })

  // A scanned product can also be a built-in food (same off:<barcode> id): show it once.
  const seen = new Set<string>()
  return [...userHits, ...dbHits].sort((a, b) => b.score - a.score)
    .filter((h) => !seen.has(h.food.id) && seen.add(h.food.id)).slice(0, limit)
}

/** Share of the query's words (3+ letters) found in the food's name or aliases. */
export function wordCoverage(query: string, foodName: string, aliases = ''): number {
  const words = query.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2)
  if (words.length === 0) return 1
  const target = `${foodName} ${aliases}`.toLowerCase()
  return words.filter((w) => target.includes(w.slice(0, Math.max(3, w.length - 1)))).length / words.length
}

/**
 * Best database match for an AI-identified item, or undefined if nothing is close enough.
 * Prefers hits that cover more of the query's words, then (when the AI's estimate is given) one
 * whose energy density is in the same ballpark, so "toor dal" picks cooked pigeon peas, not raw.
 */
export async function bestMatch(name: string, aiKcalPer100?: number): Promise<SearchHit | undefined> {
  const [hits, fdb] = await Promise.all([searchFoods(name, 10), loadFoodDb()])
  const ranked = hits
    .map((h, i) => ({ h, i, cov: wordCoverage(name, h.food.name, fdb.aliases.get(h.food.id)) }))
    .filter((x) => x.cov >= 0.75)
    .sort((a, b) => b.cov - a.cov || a.i - b.i)
  if (!ranked.length) return undefined
  if (aiKcalPer100 && aiKcalPer100 > 0) {
    const close = ranked.find(({ h }) => {
      const r = (h.food.per100.kcal ?? 0) / aiKcalPer100
      return r > 0.5 && r < 2
    })
    if (close) return close.h
  }
  return ranked[0].h
}
