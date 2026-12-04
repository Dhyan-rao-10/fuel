import { liveQuery } from 'dexie'
import MiniSearch from 'minisearch'
import { alive, db, type Food } from '../db/db'
import { loadFoodDb, searchDb, stripSizeWords, wordCoverage, type DbHit } from './foodDb'
import type { SearchRequest, SearchResponse } from './foodSearch.worker'
import { recipeToFood } from './recipes'

export { wordCoverage }

// ---------- bundled database: searched in a Web Worker when available ----------

let worker: Worker | null | undefined
let nextId = 0
const pending = new Map<number, { resolve: (h: DbHit[]) => void; reject: (e: Error) => void }>()

function getWorker(): Worker | null {
  if (worker !== undefined) return worker
  if (typeof Worker === 'undefined') return (worker = null)
  try {
    worker = new Worker(new URL('./foodSearch.worker.ts', import.meta.url), { type: 'module' })
  } catch {
    return (worker = null)
  }
  worker.onmessage = (e: MessageEvent<SearchResponse>) => {
    const p = pending.get(e.data.id)
    if (!p) return
    pending.delete(e.data.id)
    if ('error' in e.data) p.reject(new Error(e.data.error))
    else p.resolve(e.data.hits)
  }
  // If the worker can't start, search on the main thread instead (slower, but works).
  worker.onerror = () => {
    worker = null
    for (const [id, p] of pending) {
      pending.delete(id)
      void mainThreadSearch(lastQuery.get(id) ?? '', 200).then(p.resolve, p.reject)
    }
  }
  return worker
}
const lastQuery = new Map<number, string>()

async function mainThreadSearch(q: string, limit: number): Promise<DbHit[]> {
  const fdb = await loadFoodDb()
  return q ? searchDb(fdb, q, limit) : []
}

function dbSearch(q: string, limit = 200): Promise<DbHit[]> {
  const w = getWorker()
  if (!w) return mainThreadSearch(q, limit)
  const id = ++nextId
  lastQuery.set(id, q)
  return new Promise<DbHit[]>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    w.postMessage({ id, q, limit } satisfies SearchRequest)
  }).finally(() => lastQuery.delete(id))
}

/** Loads the database and builds the search index in the background, so the first search is instant. */
export function warmFoodSearch(): Promise<unknown> {
  return dbSearch('', 0)
}

// ---------- your own foods: index kept up to date as the database changes ----------

/** Foods the user created (custom, label scans, recipes) and products scanned before. */
async function userFoods(): Promise<Food[]> {
  const [foods, recipes, scanned] = await Promise.all([db.foods.toArray(), db.recipes.toArray(), db.barcodeCache.toArray()])
  const scannedFoods = scanned.flatMap((r) => (r.food ? [r.food] : []))
  return [...foods.filter(alive), ...recipes.filter(alive).map(recipeToFood), ...scannedFoods]
}

interface UserIndex { index: MiniSearch; byId: Map<string, Food> }
let userIndex: Promise<UserIndex> | null = null

function buildUserIndex(mine: Food[]): UserIndex {
  const index = new MiniSearch({ fields: ['name', 'brand'], searchOptions: { prefix: true, fuzzy: 0.2, combineWith: 'AND' } })
  index.addAll(mine.map((f) => ({ id: f.id, name: f.name, brand: f.brand ?? '' })))
  return { index, byId: new Map(mine.map((f) => [f.id, f])) }
}

/** Built once, then rebuilt only when your foods, recipes or scans change (not on every keystroke). */
function getUserIndex(): Promise<UserIndex> {
  if (!userIndex) {
    userIndex = userFoods().then(buildUserIndex)
    let first = true
    liveQuery(userFoods).subscribe({
      next: (mine) => {
        if (first) { first = false; return }
        userIndex = Promise.resolve(buildUserIndex(mine))
      },
      error: () => { userIndex = null },
    })
  }
  return userIndex
}

// ---------- search ----------

export interface SearchHit {
  food: Food
  score: number
}

/** Your own foods (boosted) and the bundled database, best first, each food once. */
async function search(q: string, limit: number): Promise<(SearchHit & { alias?: string })[]> {
  const [dbHits, mine] = await Promise.all([dbSearch(q), getUserIndex()])
  const userHits = mine.index.search(q).map((r) => ({ food: mine.byId.get(r.id as string)!, score: r.score * 3 }))
  // A scanned product can also be a built-in food (same off:<barcode> id): show it once.
  const seen = new Set<string>()
  return [...userHits, ...dbHits].sort((a, b) => b.score - a.score)
    .filter((h) => !seen.has(h.food.id) && seen.add(h.food.id)).slice(0, limit)
}

export async function searchFoods(query: string, limit = 40): Promise<SearchHit[]> {
  const q = query.trim()
  if (!q) return []
  return (await search(q, limit)).map(({ food, score }) => ({ food, score }))
}

/**
 * Best database match for an AI-identified item, or undefined if nothing is close enough.
 * Prefers hits that cover more of the query's words, then (when the AI's estimate is given) one
 * whose energy density is in the same ballpark, so "toor dal" picks cooked pigeon peas, not raw.
 */
export async function bestMatch(name: string, aiKcalPer100?: number): Promise<SearchHit | undefined> {
  const q = stripSizeWords(name.trim())
  if (!q) return undefined
  const ranked = (await search(q, 10))
    .map((h, i) => ({ h, i, cov: wordCoverage(q, h.food.name, h.alias) }))
    .filter((x) => x.cov >= 0.75)
    .sort((a, b) => b.cov - a.cov || a.i - b.i)
  if (!ranked.length) return undefined
  // Near-ties ("Akshayakalpa Cow Milk" vs "... Slim Milk"): take the one whose energy is closest to the AI's.
  if (aiKcalPer100 && aiKcalPer100 > 0) {
    const best = ranked[0]
    const gap = (x: (typeof ranked)[number]) => Math.abs(Math.log((x.h.food.per100.kcal || 1e-6) / aiKcalPer100))
    const tied = ranked.filter((x) => x.cov === best.cov && x.h.score >= best.h.score * 0.9 && gap(x) < Math.log(2))
    if (tied.length > 1) {
      const pick = tied.reduce((a, b) => (gap(b) < gap(a) ? b : a))
      return { food: pick.h.food, score: pick.h.score }
    }
  }
  const pick = (aiKcalPer100 && aiKcalPer100 > 0 && ranked.find(({ h }) => {
    const r = (h.food.per100.kcal ?? 0) / aiKcalPer100
    return r > 0.5 && r < 2
  })) || ranked[0]
  return { food: pick.h.food, score: pick.h.score }
}
