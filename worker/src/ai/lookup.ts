// Restaurant and packaged-brand dishes ("California Burrito Mexican Paneer Rice Bowl, regular"):
// look up the chain's listed nutrition on the web instead of guessing from a photo.
import { z } from 'zod'
import type { Env } from '../env'
import { runChain } from './chain'

export const LOOKUP_SYSTEM = `You find the published nutrition of one specific restaurant or packaged-brand food from web search results.
Use ONLY numbers stated in the results given to you. Never estimate or invent: if no result lists this item's nutrition, return {"found":false}.
Prefer, in order: the brand's own nutrition page or menu; a delivery app listing (Swiggy, Zomato); a food database entry for that exact item (FatSecret, HealthifyMe, MyFitnessPal, Nutritionix).
The user is in India: prefer the Indian menu and Indian listings, since recipes and sizes differ by country.
Match the exact item and the size asked for (regular, large, small, half). If only another size is listed, scale it and say so in "note".
Always give nutrition for the WHOLE item at that size (a whole medium pizza, a whole bowl), even if the request mentions slices or pieces; report the slice or piece count in "pieces".

Return ONLY a JSON object, no prose:
{"found":true,"name":string,"brand":string,"size":string|null,"servingGrams":number|null,"pieces":number|null,"kcal":number,"protein":number|null,"carbs":number|null,"fat":number|null,"fiber":number|null,"source":string,"url":string|null,"country":string|null,"note":string}

- Nutrition is for one serving of the size asked for, not per 100 g.
- protein, carbs, fat, fiber: null when the result doesn't state them. Never write 0 for a value that is missing.
- servingGrams: weight of that serving if listed, else null.
- pieces: how many slices or pieces that serving has, for food eaten by the slice or piece (a medium pizza, momos, wings), else null.
- source: who published the numbers, e.g. "California Burrito menu", "FatSecret India".
- url: the URL of the result you used, copied exactly.
- country: the country whose menu or listing the numbers are for, e.g. "India", "UK", or null if unclear.
- note: one short sentence, e.g. which size was listed, or "".`

const num = z.coerce.number().finite().nonnegative()
const optNum = z.union([z.null(), num]).optional()

export const lookupSchema = z.union([
  z.object({
    found: z.literal(true),
    name: z.string().min(1),
    brand: z.string().min(1),
    size: z.string().nullable().optional(),
    servingGrams: optNum,
    pieces: optNum,
    kcal: num.refine((v) => v > 0),
    protein: optNum,
    carbs: optNum,
    fat: optNum,
    fiber: optNum,
    source: z.string().min(1),
    url: z.string().nullable().optional(),
    country: z.string().nullable().optional(),
    note: z.string().optional(),
  }),
  z.object({ found: z.literal(false) }).passthrough(),
])
export type Lookup = z.infer<typeof lookupSchema>

export const lookupRequestSchema = z.object({
  brand: z.string().trim().min(1).max(100),
  dish: z.string().trim().min(1).max(200),
})

const FOUND_TTL = 30 * 86_400_000 // menus change slowly
const MISSING_TTL = 86_400_000 // a miss is retried the next day

export const lookupKey = (brand: string, dish: string) =>
  `${brand} ${dish}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

interface SearchResult { title: string; url: string; content: string }

/** Tavily web search (free: 1,000 searches a month, no card). */
async function webSearch(key: string, query: string): Promise<SearchResult[]> {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, max_results: 6, search_depth: 'basic', include_answer: false, country: 'india' }),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new Error(`Web search failed (HTTP ${res.status})`)
  const json = (await res.json()) as { results?: SearchResult[] }
  return (json.results ?? []).filter((r) => r.url && r.content)
}

const MOCK_RESULTS: SearchResult[] = [{
  title: 'Mexican Paneer Rice Bowl (California Burrito)',
  url: 'https://www.fatsecret.co.in/calories-nutrition/california-burrito/mexican-paneer-rice-bowl/1-serving',
  content: 'Cals 792 Fat 31g Carbs 98g Prot 36g',
}]

/** Models often write 0 for a value the listing doesn't give; an unknown weight or fibre is not zero. */
function tidy(l: Lookup): Lookup {
  if (!l.found) return l
  // Calories have to come from somewhere, so three zeros mean the listing only gave calories.
  const noMacros = !l.protein && !l.carbs && !l.fat
  return { ...l, ...(noMacros ? { protein: null, carbs: null, fat: null } : {}), servingGrams: l.servingGrams || null, pieces: l.pieces || null, fiber: l.fiber || null }
}

export type LookupResult = Lookup & { provider?: string; cached?: boolean; reason?: string }

export async function lookupDish(env: Env, brand: string, dish: string): Promise<LookupResult> {
  if (!env.TAVILY_API_KEY) return { found: false, reason: 'Web lookup is off: add a free Tavily key to the Worker.' }
  const key = lookupKey(brand, dish)
  const row = await env.DB.prepare('SELECT data, fetched_at FROM dish_lookups WHERE key = ?').bind(key).first<{ data: string; fetched_at: number }>()
  if (row) {
    const hit = lookupSchema.safeParse(JSON.parse(row.data))
    if (hit.success && Date.now() - row.fetched_at < (hit.data.found ? FOUND_TTL : MISSING_TTL)) return { ...tidy(hit.data), cached: true }
  }
  // Local testing: TAVILY_API_KEY=mock with ALLOW_MOCK=1 returns one canned listing.
  const results = env.ALLOW_MOCK === '1' && env.TAVILY_API_KEY === 'mock' ? MOCK_RESULTS : await webSearch(env.TAVILY_API_KEY, `${brand} India ${dish} nutrition calories protein carbs fat`)
  let data: Lookup = { found: false }
  let provider: string | undefined
  if (results.length) {
    const text = `Restaurant or brand: ${brand}\nItem (with size if given): ${dish}\n\nSearch results:\n` +
      results.map((r, i) => `[${i + 1}] ${r.title}\n${r.url}\n${r.content.slice(0, 1200)}`).join('\n\n')
    // A quick extraction: an AI that hangs is skipped after 12 s instead of 30.
    const out = await runChain(env, { system: LOOKUP_SYSTEM, text, timeoutMs: 12_000 }, lookupSchema)
    data = tidy(out.data)
    provider = out.provider
    // Only cite a page that was actually in the results.
    if (data.found && !results.some((r) => r.url === data.url)) data = { ...data, url: null }
  }
  await env.DB.prepare(
    'INSERT INTO dish_lookups (key, data, fetched_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET data = ?2, fetched_at = ?3',
  ).bind(key, JSON.stringify(data), Date.now()).run()
  return { ...data, provider }
}
