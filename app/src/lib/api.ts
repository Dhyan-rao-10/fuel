import { z } from 'zod'
import { getSetting, SETTING } from '../db/db'

export interface ServerConfig {
  token: string
  /** Empty = same origin (the Worker serves the app). */
  baseUrl?: string
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** The request never got an answer: offline, or the connection was cut while waiting. */
export class ConnectionError extends ApiError {
  constructor() {
    super(navigator.onLine === false ? "You're offline. Try again when you're back online." : 'The connection dropped. Please try again.', 0)
  }
}

export async function serverConfig(): Promise<ServerConfig | undefined> {
  const cfg = await getSetting<ServerConfig>(SETTING.server)
  return cfg?.token ? cfg : undefined
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const cfg = await serverConfig()
  if (!cfg) throw new ApiError('Connect your server in Settings first.', 0)
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${cfg.token}`)
  let body = init.body
  if (init.json !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(init.json)
  }
  let res: Response
  try {
    res = await fetch(`${cfg.baseUrl?.replace(/\/$/, '') ?? ''}${path}`, { ...init, headers, body })
  } catch (e) {
    if (e instanceof Error && e.name === 'TimeoutError') throw new ApiError('That took too long. Please try again.', 0)
    throw new ConnectionError()
  }
  if (!res.ok) {
    let msg = `Server error (${res.status})`
    try {
      const j = (await res.json()) as { error?: string }
      if (j.error) msg = j.error
    } catch { /* not JSON */ }
    throw new ApiError(msg, res.status)
  }
  try {
    return (await res.json()) as T
  } catch {
    throw new ConnectionError() // cut off halfway through the answer
  }
}

// ---------- AI ----------

const offline = () => navigator.onLine === false
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * An AI request takes seconds, and iPhones cut open requests when the screen locks, you switch apps
 * or the signal changes. Asking again is safe (nothing is saved on the server), so do that quietly,
 * once the app is back on screen and online.
 */
export async function aiRequest<T>(path: string, json: unknown, retries = 2): Promise<T> {
  if (offline()) throw new ConnectionError() // no point waiting for a signal that was never there
  for (let attempt = 0; ; attempt++) {
    try {
      return await api<T>(path, { method: 'POST', json, signal: AbortSignal.timeout(60_000) })
    } catch (e) {
      if (!(e instanceof ConnectionError) || attempt >= retries) throw e
      await sleep(500 * (attempt + 1))
      for (let i = 0; i < 20 && (offline() || globalThis.document?.hidden); i++) await sleep(500)
    }
  }
}

const num = z.coerce.number().finite().nonnegative()

export const aiItemSchema = z.object({
  name: z.string().min(1),
  /** Restaurant or brand you named ("California Burrito"); looked up on the web. */
  brand: z.string().nullish().transform((v) => v?.trim() || undefined),
  /** Short name to look up in the food database. */
  search: z.string().optional().default(''),
  qty: num.optional().default(1),
  unit: z.string().optional().default('serving'),
  grams: num,
  kcal: num,
  protein: num.optional().default(0),
  carbs: num.optional().default(0),
  fat: num.optional().default(0),
  fiber: num.optional(),
  confidence: z.coerce.number().min(0).max(1).optional().default(0.5),
  /** You stated this item's calories yourself, e.g. from the restaurant's website: they win over any lookup. */
  given: z.unknown().optional().transform((v) => v === true || v === 'true'),
})
export type AiItem = z.infer<typeof aiItemSchema>

export const aiMealSchema = z.object({
  items: z.array(aiItemSchema),
  notes: z.string().optional(),
  provider: z.string().optional(),
})
export type AiMeal = z.infer<typeof aiMealSchema>

const optNum = num.optional().nullable().transform((v) => v ?? undefined)
export const aiLabelSchema = z.object({
  name: z.string().optional().nullable().transform((v) => v ?? undefined),
  brand: z.string().optional().nullable().transform((v) => v ?? undefined),
  servingGrams: optNum,
  per100: z.object({
    kcal: num, protein: optNum, carbs: optNum, fat: optNum, fiber: optNum, sugar: optNum,
    satFat: optNum, cholesterol: optNum, sodium: optNum, calcium: optNum, iron: optNum, potassium: optNum,
  }),
  provider: z.string().optional(),
})
export type AiLabel = z.infer<typeof aiLabelSchema>

export interface AiImage {
  mime: string
  data: string // base64, no data: prefix
}

const optNumber = num.nullish().transform((v) => v ?? undefined)
export const dishLookupSchema = z.union([
  z.object({
    found: z.literal(true),
    name: z.string(),
    brand: z.string(),
    size: z.string().nullish().transform((v) => v ?? undefined),
    servingGrams: optNumber,
    /** Slices or pieces in that serving (a medium pizza: 6). */
    pieces: optNumber,
    kcal: num,
    /** Unset when the listing only gives calories. */
    protein: optNumber,
    carbs: optNumber,
    fat: optNumber,
    fiber: optNumber,
    source: z.string(),
    url: z.string().nullish().transform((v) => v ?? undefined),
    /** Whose menu the numbers are for; recipes differ by country. */
    country: z.string().nullish().transform((v) => v ?? undefined),
    note: z.string().optional(),
  }),
  z.object({ found: z.literal(false), reason: z.string().optional() }),
])
export type DishLookup = z.infer<typeof dishLookupSchema>

/** A restaurant or brand dish's listed nutrition, found on the web by the Worker. */
export async function lookupDish(brand: string, dish: string): Promise<DishLookup> {
  return dishLookupSchema.parse(await aiRequest('/api/ai/lookup', { brand, dish }))
}

export async function aiMealFromPhoto(image: AiImage, note?: string): Promise<AiMeal> {
  return aiMealSchema.parse(await aiRequest('/api/ai/meal', { image, text: note }))
}

export async function aiMealFromText(text: string): Promise<AiMeal> {
  return aiMealSchema.parse(await aiRequest('/api/ai/meal', { text }))
}

export async function aiReadLabel(image: AiImage): Promise<AiLabel> {
  return aiLabelSchema.parse(await aiRequest('/api/ai/label', { image }))
}

export const suggestionsSchema = z.object({
  reply: z.string(),
  ideas: z.array(z.object({
    title: z.string(),
    why: z.string().nullish().transform((v) => v || undefined),
    items: z.array(aiItemSchema),
  })),
  provider: z.string().optional(),
})
export type Suggestions = z.infer<typeof suggestionsSchema>

/** Meal ideas for a question like "how can I get 350 more calories for breakfast?" */
export async function aiSuggest(question: string, context: string, previous: { question: string; answer: string }[]): Promise<Suggestions> {
  return suggestionsSchema.parse(await aiRequest('/api/ai/suggest', { question, context, previous }))
}

export interface AiUsageRow {
  provider: string
  model: string
  used: number
  exhausted: boolean
  busy?: boolean
  configured: boolean
  /** Today's most recent error from this provider, if any. */
  lastError?: string | null
  /** Only for your laptop: whether it is connected right now. */
  online?: boolean
}

/** "laptop:opus" -> "Claude on your laptop (opus)"; other providers are shown as they are. */
export function providerLabel(id: string): string {
  return id.startsWith('laptop:') ? `Claude on your laptop (${id.slice(7)})` : id
}

export async function aiUsage(): Promise<AiUsageRow[]> {
  return (await api<{ providers: AiUsageRow[] }>('/api/ai/usage')).providers
}

export interface AiProviderTest {
  provider: string
  model: string
  ok: boolean
  ms: number
  error?: string
}

/** Sends one small request to every configured AI provider (uses one request of each free quota). */
export async function testAiProviders(): Promise<AiProviderTest[]> {
  return (await api<{ results: AiProviderTest[] }>('/api/ai/test', { method: 'POST' })).results
}

/** Shrinks a photo to fit 1024 px and re-encodes as JPEG: faster upload, fewer AI tokens. */
export async function prepareImage(file: Blob, maxSide = 1024): Promise<AiImage> {
  const bitmap = await createImageBitmap(file)
  const s = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * s)
  canvas.height = Math.round(bitmap.height * s)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const dataUrl = canvas.toDataURL('image/jpeg', 0.82)
  return { mime: 'image/jpeg', data: dataUrl.slice(dataUrl.indexOf(',') + 1) }
}
