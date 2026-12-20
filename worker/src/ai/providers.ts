import type { Env } from '../env'
import { askLaptop } from './laptopClient'

export interface AiRequest {
  system: string
  text: string
  image?: { mime: string; data: string }
  /** Give up on a single provider after this many ms (default 30 s). */
  timeoutMs?: number
  /** Multiplies how long each provider gets before the next one is asked too, for longer answers. */
  patience?: number
  /** Aborted when another provider answered first. */
  signal?: AbortSignal
}

export type ProviderName = 'gemini' | 'groq' | 'openrouter' | 'workers-ai' | 'laptop' | 'mock'

export interface ProviderSpec {
  provider: ProviderName
  model: string
}

/** The provider's free quota is used up (or it's throttling): skip it for the rest of the day. */
export class RateLimitError extends Error {
  /** When the limit resets (ms), if known: try again then instead of waiting for the next day. */
  retryAt?: number
  constructor(message: string, retryAt?: number) {
    super(message)
    this.retryAt = retryAt
  }
}
/** Any other failure: try the next provider, but keep this one for later requests. */
export class ProviderError extends Error {}
/** The laptop is off: normal, so it isn't recorded as a failure. */
export class OfflineError extends Error {}

export function parseChain(chain: string): ProviderSpec[] {
  return chain.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const i = s.indexOf(':')
    return { provider: s.slice(0, i) as ProviderName, model: s.slice(i + 1) }
  })
}

export function isConfigured(spec: ProviderSpec, env: Env): boolean {
  switch (spec.provider) {
    case 'gemini': return !!env.GEMINI_API_KEY
    case 'groq': return !!env.GROQ_API_KEY
    case 'openrouter': return !!env.OPENROUTER_API_KEY
    case 'workers-ai': return !!env.AI
    case 'laptop': return !!env.LAPTOP
    case 'mock': return env.ALLOW_MOCK === '1'
    default: return false
  }
}

const TIMEOUT_MS = 30_000

async function post(url: string, headers: Record<string, string>, body: unknown, { timeoutMs = TIMEOUT_MS, signal }: AiRequest): Promise<unknown> {
  let res: Response
  let text: string
  const timeout = AbortSignal.timeout(timeoutMs)
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    })
    text = await res.text()
  } catch (e) {
    throw new ProviderError(`network: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (res.status === 429) {
    // A short per-minute limit says when to come back; without that it's treated as the daily quota.
    const wait = Number(res.headers.get('retry-after'))
    throw new RateLimitError(text.slice(0, 300), wait > 0 ? Date.now() + wait * 1000 : undefined)
  }
  if (!res.ok) throw new ProviderError(`HTTP ${res.status}: ${text.slice(0, 300)}`)
  try {
    return JSON.parse(text)
  } catch {
    throw new ProviderError('response was not JSON')
  }
}

/** Gemini 2.x models take a thinking budget; Gemini 3 and later take a thinking level. */
const thinking = (model: string) => (/gemini-2\./.test(model) ? { thinkingBudget: 0 } : { thinkingLevel: 'low' })

async function gemini(spec: ProviderSpec, req: AiRequest, key: string): Promise<string> {
  const parts: unknown[] = []
  if (req.image) parts.push({ inline_data: { mime_type: req.image.mime, data: req.image.data } })
  parts.push({ text: req.text })
  const json = (await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.model)}:generateContent`,
    { 'x-goog-api-key': key },
    {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: 'user', parts }],
      // Flash models think at "medium" by default, which made even tiny requests take 30 s or more.
      // Naming foods and estimating portions doesn't need long reasoning.
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2, thinkingConfig: thinking(spec.model) },
    },
    req,
  )) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
  const out = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('')
  if (!out) throw new ProviderError('empty response')
  return out
}

function openAiMessages(req: AiRequest) {
  const content: unknown[] = [{ type: 'text', text: req.text }]
  if (req.image) content.push({ type: 'image_url', image_url: { url: `data:${req.image.mime};base64,${req.image.data}` } })
  return [{ role: 'system', content: req.system }, { role: 'user', content }]
}

async function openAiCompatible(base: string, spec: ProviderSpec, req: AiRequest, key: string, jsonMode: boolean): Promise<string> {
  const json = (await post(`${base}/chat/completions`, { Authorization: `Bearer ${key}` }, {
    model: spec.model,
    messages: openAiMessages(req),
    temperature: 0.2,
    max_tokens: 4096,
    ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
    // OpenRouter's free models are often reasoning models; keep their thinking short (others ignore this).
    ...(base.includes('openrouter') ? { reasoning: { effort: 'low' } } : {}),
  }, req)) as { choices?: { message?: { content?: string } }[] }
  const out = json.choices?.[0]?.message?.content
  if (!out) throw new ProviderError('empty response')
  return out
}

async function workersAi(spec: ProviderSpec, req: AiRequest, ai: Ai): Promise<string> {
  let res: unknown
  try {
    res = await (ai as unknown as { run: (m: string, i: unknown) => Promise<unknown> }).run(spec.model, {
      messages: openAiMessages(req), max_tokens: 4096, temperature: 0.2,
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // Free allocation used up, or capacity errors
    if (/allocation|429|rate|capacity|4006/i.test(msg)) throw new RateLimitError(msg)
    throw new ProviderError(msg)
  }
  const r = (res as { response?: unknown }).response
  if (r == null) throw new ProviderError('empty response')
  return typeof r === 'string' ? r : JSON.stringify(r)
}

/** Claude Code on your own laptop, signed in with your own plan. */
async function laptop(spec: ProviderSpec, req: AiRequest, ns: DurableObjectNamespace): Promise<string> {
  const { system, text, image, timeoutMs = TIMEOUT_MS } = req
  const r = await askLaptop(ns, { system, text, image, model: spec.model, timeoutMs })
  if (r.ok) return r.text
  if (r.kind === 'offline') throw new OfflineError(r.error)
  if (r.kind === 'limit') throw new RateLimitError(r.error, r.retryAt)
  throw new ProviderError(r.error)
}

/** Fake provider for tests: "ratelimit" 429s, "busy" is overloaded, "fail" errors, "garbage" returns non-JSON, "ok" returns a meal, "restaurant" a named restaurant dish, "dish"/"nodish" a web lookup, "suggest" meal ideas, "slow" answers after 20 s. */
async function mock(spec: ProviderSpec): Promise<string> {
  if (spec.model === 'slow') await new Promise((r) => setTimeout(r, 20_000))
  if (spec.model === 'ratelimit') throw new RateLimitError('mock rate limit')
  if (spec.model === 'fail') throw new ProviderError('mock failure')
  if (spec.model === 'busy') throw new ProviderError('HTTP 503: mock overloaded')
  if (spec.model === 'garbage') return 'sorry, I cannot help'
  if (spec.model === 'dish') {
    return JSON.stringify({ found: true, name: 'Mexican Paneer Rice Bowl', brand: 'California Burrito', size: 'Regular', servingGrams: 450, kcal: 792, protein: 36, carbs: 98, fat: 31, fiber: null, source: 'FatSecret India', url: 'https://www.fatsecret.co.in/calories-nutrition/california-burrito/mexican-paneer-rice-bowl/1-serving', note: '' })
  }
  if (spec.model === 'nodish') return JSON.stringify({ found: false })
  if (spec.model === 'dishkcal') {
    return JSON.stringify({ found: true, name: 'Cake Fudge', brand: 'Corner House', size: null, servingGrams: 215, kcal: 601, protein: 0, carbs: 0, fat: 0, fiber: null, source: 'Swiggy', url: null, country: 'India', note: '' })
  }
  if (spec.model === 'dishzero') {
    return JSON.stringify({ found: true, name: 'Mexican Paneer Rice Bowl', brand: 'California Burrito', size: 'Regular', servingGrams: 0, kcal: 792, protein: 36, carbs: 98, fat: 31, fiber: 0, source: 'FatSecret India', url: null, note: '' })
  }
  if (spec.model === 'suggest') {
    return JSON.stringify({
      reply: 'These fit the 350 kcal you asked for.',
      ideas: [{ title: 'Peanut butter toast and milk', why: 'Ready in 5 minutes', items: [
        { name: 'Whole wheat bread', search: 'whole wheat bread', qty: 2, unit: 'slices', grams: 60, kcal: 150, protein: 6, carbs: 27, fat: 2 },
        { name: 'Peanut butter', search: 'peanut butter', qty: 2, unit: 'tbsp', grams: 32, kcal: 190, protein: 8, carbs: 7, fat: 16 },
      ] }],
    })
  }
  if (spec.model === 'restaurant') {
    return JSON.stringify({ items: [{ name: 'Mexican Paneer Rice Bowl (Regular)', brand: 'California Burrito', search: 'paneer rice bowl', qty: 1, unit: 'bowl', grams: 350, kcal: 450, protein: 20, carbs: 55, fat: 15, confidence: 0.9 }], notes: 'Mock restaurant meal' })
  }
  return JSON.stringify({
    items: [
      { name: 'Chapati', search: 'chapati', qty: 2, unit: 'rotis', grams: 80, kcal: 240, protein: 7, carbs: 40, fat: 5, fiber: 4, confidence: 0.8 },
      { name: 'Toor dal (arhar)', search: 'toor dal', qty: 1, unit: 'katori', grams: 150, kcal: 180, protein: 9, carbs: 22, fat: 6, confidence: 0.7 },
    ],
    notes: 'Mock result',
  })
}

export async function callProvider(spec: ProviderSpec, req: AiRequest, env: Env): Promise<string> {
  switch (spec.provider) {
    case 'gemini': return gemini(spec, req, env.GEMINI_API_KEY!)
    case 'groq': return openAiCompatible('https://api.groq.com/openai/v1', spec, req, env.GROQ_API_KEY!, true)
    // Free OpenRouter models don't all support JSON mode, so rely on the prompt + lenient parsing.
    case 'openrouter': return openAiCompatible('https://openrouter.ai/api/v1', spec, req, env.OPENROUTER_API_KEY!, false)
    case 'workers-ai': return workersAi(spec, req, env.AI!)
    case 'laptop': return laptop(spec, req, env.LAPTOP!)
    case 'mock': return mock(spec)
  }
}

/** Models often wrap JSON in ``` fences or add a sentence; pull out the outermost object. */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim()
  try {
    return JSON.parse(cleaned)
  } catch {
    const a = cleaned.indexOf('{'), b = cleaned.lastIndexOf('}')
    if (a >= 0 && b > a) {
      try { return JSON.parse(cleaned.slice(a, b + 1)) } catch { /* fall through */ }
    }
    throw new ProviderError('model did not return valid JSON')
  }
}
