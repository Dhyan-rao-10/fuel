// The bundled food database (INDB + USDA + curated staples) and its search ranking. No Dexie or DOM
// here, so the same code runs in the search Web Worker, on the main thread as a fallback, and in tests.
import MiniSearch from 'minisearch'
import type { Food, FoodSource } from '../db/db'
import { NUTRIENT_KEYS, type Nutrients } from './nutrients'

type Row = [string, string, FoodSource, (number | null)[], [string, number][], string, string?]
interface FoodsJson {
  v: number
  nutrients: string[]
  foods: Row[]
}

export interface FoodDb {
  byId: Map<string, Food>
  /** Indian names for USDA staples ("toor dal" for pigeon peas), searched alongside the name. */
  aliases: Map<string, string>
  search: MiniSearch<{ id: string; name: string; category: string; aliases: string }>
}

/** A database search result. `alias` is passed along so callers can judge how well it matches. */
export interface DbHit {
  food: Food
  score: number
  alias?: string
}

let loading: Promise<FoodDb> | null = null

/** Loads the bundled database (precached by the service worker, so it works offline). */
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

/**
 * Ranks: everyday staples first, then Indian dishes slightly ahead of USDA, then shorter names
 * (USDA has long descriptive names like "Egg, whole, cooked, hard-boiled").
 */
export function searchDb(fdb: FoodDb, query: string, limit = 200): DbHit[] {
  const q = stripSizeWords(query)
  let results = fdb.search.search(q)
  if (results.length === 0) results = fdb.search.search(q, { combineWith: 'OR' })
  return results.slice(0, 200).map((r) => {
    const food = fdb.byId.get(r.id as string)!
    const sourceBoost = food.source === 'indb' ? 1.3 : 1
    const lengthPenalty = 1 / (1 + food.name.length / 60)
    // Curated everyday staples ("curd" → plain yogurt, "banana" → raw banana) beat dishes and dips.
    const alias = fdb.aliases.get(food.id)
    const stapleBoost = alias && wordCoverage(q, food.name, alias) === 1 ? 2.5 : 1
    // Dal is logged cooked far more often than as dry pulses, unless you ask for raw.
    const rawPulse = /legume/i.test(food.category ?? '') && /\braw\b/i.test(food.name) && !/\b(raw|dry|uncooked)\b/i.test(q) ? 0.5 : 1
    return { food, alias, score: r.score * sourceBoost * lengthPenalty * stapleBoost * rawPulse }
  }).sort((a, b) => b.score - a.score).slice(0, limit)
}

const SIZE_WORDS = /\b(extra|large|big|medium|small|tiny|huge)\b/gi

/** "2 large bananas" → "bananas": sizes are picked as a portion, not searched for. */
export function stripSizeWords(q: string): string {
  const stripped = q.replace(SIZE_WORDS, ' ').replace(/\s+/g, ' ').trim()
  return stripped || q
}

/** Share of the query's words (3+ letters) found in the food's name or aliases. */
export function wordCoverage(query: string, foodName: string, aliases = ''): number {
  const words = query.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2)
  if (words.length === 0) return 1
  const target = `${foodName} ${aliases}`.toLowerCase()
  return words.filter((w) => target.includes(w.slice(0, Math.max(3, w.length - 1)))).length / words.length
}
