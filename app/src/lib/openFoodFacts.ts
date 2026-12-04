import { alive, db, type Food, type Portion } from '../db/db'
import type { NutrientKey, Nutrients } from './nutrients'

// Open Food Facts nutriment key -> [our key, multiplier to our unit]. OFF stores minerals/vitamins in grams.
const MAP: [string, NutrientKey, number][] = [
  ['energy-kcal_100g', 'kcal', 1],
  ['proteins_100g', 'protein', 1],
  ['carbohydrates_100g', 'carbs', 1],
  ['fat_100g', 'fat', 1],
  ['fiber_100g', 'fiber', 1],
  ['sugars_100g', 'sugar', 1],
  ['saturated-fat_100g', 'satFat', 1],
  ['cholesterol_100g', 'cholesterol', 1000],
  ['sodium_100g', 'sodium', 1000],
  ['potassium_100g', 'potassium', 1000],
  ['calcium_100g', 'calcium', 1000],
  ['iron_100g', 'iron', 1000],
  ['magnesium_100g', 'magnesium', 1000],
  ['zinc_100g', 'zinc', 1000],
  ['phosphorus_100g', 'phosphorus', 1000],
  ['vitamin-a_100g', 'vitA', 1e6],
  ['vitamin-c_100g', 'vitC', 1000],
  ['vitamin-d_100g', 'vitD', 1e6],
  ['vitamin-e_100g', 'vitE', 1000],
  ['vitamin-k_100g', 'vitK', 1e6],
  ['vitamin-b1_100g', 'vitB1', 1000],
  ['vitamin-b2_100g', 'vitB2', 1000],
  ['vitamin-pp_100g', 'vitB3', 1000],
  ['vitamin-b6_100g', 'vitB6', 1000],
  ['vitamin-b12_100g', 'vitB12', 1e6],
  ['vitamin-b9_100g', 'folate', 1e6],
]

interface OffProduct {
  product_name?: string
  product_name_en?: string
  brands?: string
  serving_size?: string
  serving_quantity?: number | string
  quantity?: string
  product_quantity?: number | string
  nutriments?: Record<string, number | string>
}

export function offToFood(code: string, p: OffProduct): Food | null {
  const n = p.nutriments ?? {}
  const per100: Nutrients = {}
  for (const [src, key, mult] of MAP) {
    const v = Number(n[src])
    if (n[src] !== undefined && n[src] !== '' && Number.isFinite(v)) per100[key] = v * mult
  }
  if (per100.kcal == null) {
    const kj = Number(n['energy_100g'] ?? n['energy-kj_100g'])
    if (Number.isFinite(kj) && kj > 0) per100.kcal = kj / 4.184
  }
  if (per100.sodium == null && n['salt_100g'] !== undefined) {
    const salt = Number(n['salt_100g'])
    if (Number.isFinite(salt)) per100.sodium = (salt / 2.5) * 1000
  }
  if (per100.kcal == null) return null

  const portions: Portion[] = []
  const sq = Number(p.serving_quantity)
  if (Number.isFinite(sq) && sq > 0) portions.push({ label: p.serving_size ? `1 serving (${p.serving_size})` : '1 serving', grams: sq })
  const pq = Number(p.product_quantity)
  if (Number.isFinite(pq) && pq > 0 && pq !== sq) portions.push({ label: `Whole pack${p.quantity ? ` (${p.quantity})` : ''}`, grams: pq })

  const name = (p.product_name || p.product_name_en || '').trim() || `Product ${code}`
  return { id: `off:${code}`, name, brand: p.brands?.split(',')[0]?.trim() || undefined, source: 'off', per100, portions, barcode: code }
}

export type LookupResult = { status: 'found'; food: Food } | { status: 'not-found' } | { status: 'offline' }

/** Barcode lookup: your saved foods first, then the local cache, then Open Food Facts. */
export async function lookupBarcode(code: string): Promise<LookupResult> {
  const mine = (await db.foods.where('barcode').equals(code).toArray()).filter(alive)
  if (mine.length) return { status: 'found', food: mine.sort((a, b) => b.updatedAt - a.updatedAt)[0] }

  const cached = await db.barcodeCache.get(code)
  const fresh = cached && Date.now() - cached.fetchedAt < 30 * 86_400_000
  if (cached?.food && fresh) return { status: 'found', food: cached.food }

  const fields = 'product_name,product_name_en,brands,serving_size,serving_quantity,quantity,product_quantity,nutriments'
  let res: Response
  try {
    res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${fields}`)
  } catch {
    return cached?.food ? { status: 'found', food: cached.food } : { status: 'offline' }
  }
  if (res.status === 404) {
    await db.barcodeCache.put({ barcode: code, food: null, fetchedAt: Date.now() })
    return { status: 'not-found' }
  }
  if (!res.ok) return cached?.food ? { status: 'found', food: cached.food } : { status: 'offline' }
  const json = (await res.json()) as { status?: number; product?: OffProduct }
  const food = json.status === 1 && json.product ? offToFood(code, json.product) : null
  await db.barcodeCache.put({ barcode: code, food, fetchedAt: Date.now() })
  return food ? { status: 'found', food } : { status: 'not-found' }
}
