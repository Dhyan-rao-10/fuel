import { z } from 'zod'
import type { Env } from '../env'
import { laptopOnline } from './laptopClient'
import { callProvider, extractJson, isConfigured, OfflineError, parseChain, ProviderError, RateLimitError, type AiRequest, type ProviderSpec } from './providers'

const today = () => new Date().toISOString().slice(0, 10) // UTC day, matching most free-tier resets

interface UsageRow {
  provider: string
  model: string
  used: number
  exhausted: number
  cooldown_until: number
  last_error: string | null
}

/** The whole chain gives up after this long, so a photo never leaves you waiting minutes. */
const CHAIN_BUDGET_MS = 45_000
/**
 * How long a provider gets before the next one is started alongside it; the first valid answer wins.
 * Claude on the laptop normally takes 3-9 s, the cloud models 1-3 s.
 */
const headStart = (spec: ProviderSpec) => (spec.provider === 'laptop' ? 15_000 : 5_000)
/** Overloaded or timing out: skip it for this long, then try it again. */
const COOLDOWN_MS = 15 * 60_000
const isOverloaded = (msg: string) => /HTTP 50[234]|UNAVAILABLE|overloaded|timed? ?out|aborted|network:/i.test(msg)

export async function usageToday(env: Env): Promise<Map<string, UsageRow>> {
  const { results } = await env.DB.prepare('SELECT provider, model, used, exhausted, cooldown_until, last_error FROM ai_usage WHERE day = ?').bind(today()).all<UsageRow>()
  return new Map(results.map((r) => [`${r.provider}:${r.model}`, r]))
}

/** `reset`: a successful test clears today's "limit hit" mark, so the provider is tried again. */
async function record(env: Env, spec: ProviderSpec, outcome: 'ok' | 'exhausted' | 'error', error?: string, reset = false, retryAt = 0) {
  const cooldown = outcome === 'error' && error && isOverloaded(error) ? Date.now() + COOLDOWN_MS : retryAt
  await env.DB.prepare(
    `INSERT INTO ai_usage (day, provider, model, used, exhausted, last_error, cooldown_until) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
     ON CONFLICT(day, provider, model) DO UPDATE SET
       used = used + ?4, exhausted = CASE WHEN ?8 THEN 0 ELSE MAX(exhausted, ?5) END,
       last_error = CASE WHEN ?8 THEN NULL ELSE COALESCE(?6, last_error) END, cooldown_until = ?7`,
  ).bind(today(), spec.provider, spec.model, outcome === 'ok' ? 1 : 0, outcome === 'exhausted' ? 1 : 0, error ?? null, cooldown, reset ? 1 : 0).run()
}

async function recordFailure(env: Env, spec: ProviderSpec, e: unknown) {
  if (e instanceof OfflineError) return
  const msg = (e instanceof Error ? e.message : String(e)).slice(0, 300)
  if (e instanceof RateLimitError) {
    // A known reset time (Claude's 5-hour window) pauses the provider until then, not for the whole day.
    if (e.retryAt) return record(env, spec, 'error', msg, false, e.retryAt)
    return record(env, spec, 'exhausted', msg)
  }
  return record(env, spec, 'error', msg)
}

export class AllProvidersFailed extends Error {
  attempts: string[]
  constructor(attempts: string[]) {
    super(attempts.length ? `All AI providers failed: ${attempts.join(' | ')}` : 'No AI provider is configured. Add an API key to the Worker.')
    this.attempts = attempts
  }
}

/** Providers in AI_CHAIN order; ones that are resting or out of quota go last, for when nothing else works. */
async function lineUp(env: Env): Promise<ProviderSpec[]> {
  const usage = await usageToday(env)
  const rank = (s: ProviderSpec) => {
    const u = usage.get(`${s.provider}:${s.model}`)
    return u?.exhausted ? 2 : (u?.cooldown_until ?? 0) > Date.now() ? 1 : 0
  }
  return parseChain(env.AI_CHAIN ?? '').filter((s) => isConfigured(s, env)).sort((x, y) => rank(x) - rank(y))
}

interface Attempt<T> {
  spec: ProviderSpec
  label: string
  started: number
  abort: AbortController
  result: Promise<{ attempt: Attempt<T>; data: T } | { attempt: Attempt<T>; error: unknown }>
}

/**
 * Ask the providers in order until one returns output that passes `schema`. A failure moves on at once.
 * A slow provider isn't waited for: after its head start the next one is asked as well, and the first
 * valid answer wins. One that was overtaken like that, or is overloaded, rests for 15 minutes;
 * a rate-limited one rests for the day, or until the time it gives.
 */
export async function runChain<T>(env: Env, req: AiRequest, schema: z.ZodType<T>): Promise<{ data: T; provider: string }> {
  const queue = await lineUp(env)
  const failures: string[] = []
  const running = new Set<Attempt<T>>()
  const deadline = Date.now() + CHAIN_BUDGET_MS
  const patience = req.patience ?? 1

  const start = (spec: ProviderSpec, left: number): Attempt<T> => {
    const attempt = { spec, label: `${spec.provider}:${spec.model}`, started: Date.now(), abort: new AbortController() } as Attempt<T>
    attempt.result = (async () => {
      const raw = await callProvider(spec, { ...req, timeoutMs: Math.min(req.timeoutMs ?? 30_000, left), signal: attempt.abort.signal }, env)
      const parsed = schema.safeParse(extractJson(raw))
      if (!parsed.success) throw new ProviderError(`unexpected JSON shape: ${parsed.error.issues[0]?.message ?? ''}`)
      return { attempt, data: parsed.data }
    })().catch((error: unknown) => ({ attempt, error }))
    running.add(attempt)
    return attempt
  }

  let newest: Attempt<T> | undefined
  while (queue.length || running.size) {
    const left = deadline - Date.now()
    const overtakeAt = newest ? newest.started + headStart(newest.spec) * patience : 0
    if (queue.length && left >= 5_000 && (!running.size || Date.now() >= overtakeAt)) {
      newest = start(queue.shift()!, left)
      continue
    }
    if (left <= 0 || !running.size) {
      failures.push(...[...running].map((a) => `${a.label}: out of time`), ...queue.map((s) => `${s.provider}:${s.model}: skipped, out of time`))
      for (const a of running) a.abort.abort()
      break
    }

    let timer: ReturnType<typeof setTimeout> | null = null
    const wakeAt = queue.length && left >= 5_000 ? Math.min(overtakeAt, deadline) : deadline
    const wake = new Promise<undefined>((r) => { timer = setTimeout(() => r(undefined), Math.max(0, wakeAt - Date.now())) })
    const done = await Promise.race([...[...running].map((a) => a.result), wake])
    clearTimeout(timer)
    if (!done) continue

    const { attempt } = done
    running.delete(attempt)
    if ('data' in done) {
      await record(env, attempt.spec, 'ok')
      for (const a of running) {
        a.abort.abort()
        // The laptop is never rested for being slow: it's the one you want to answer.
        const slow = Date.now() - a.started >= headStart(a.spec) * patience
        if (slow && a.spec.provider !== 'laptop') await record(env, a.spec, 'error', `timed out: slower than ${attempt.label}`)
      }
      return { data: done.data, provider: attempt.label }
    }
    const msg = done.error instanceof Error ? done.error.message : String(done.error)
    failures.push(`${attempt.label}: ${msg.slice(0, 160)}`)
    await recordFailure(env, attempt.spec, done.error)
    // Failed: the next one may start now, unless another is already on it.
    if (attempt === newest) newest = [...running].at(-1)
  }
  throw new AllProvidersFailed(failures)
}

export async function usageReport(env: Env) {
  const usage = await usageToday(env)
  const specs = parseChain(env.AI_CHAIN ?? '')
  const online = env.LAPTOP && specs.some((s) => s.provider === 'laptop') ? await laptopOnline(env.LAPTOP) : false
  return specs.map((spec) => {
    const u = usage.get(`${spec.provider}:${spec.model}`)
    return {
      provider: spec.provider, model: spec.model, used: u?.used ?? 0, exhausted: !!u?.exhausted,
      busy: (u?.cooldown_until ?? 0) > Date.now(), configured: isConfigured(spec, env), lastError: u?.last_error ?? null,
      ...(spec.provider === 'laptop' ? { online } : {}),
    }
  })
}

export interface ProviderTest {
  provider: string
  model: string
  ok: boolean
  ms: number
  error?: string
}

/**
 * Sends one small request to every configured provider (ignoring today's limits and cooldowns) and
 * reports which ones answer with valid output. Outcomes are recorded like normal requests, so a
 * provider that works again is used again straight away.
 */
export async function testProviders<T>(env: Env, req: AiRequest, schema: z.ZodType<T>): Promise<ProviderTest[]> {
  const specs = parseChain(env.AI_CHAIN ?? '').filter((s) => isConfigured(s, env))
  return Promise.all(specs.map(async (spec): Promise<ProviderTest> => {
    const started = Date.now()
    const base = { provider: spec.provider, model: spec.model }
    try {
      const parsed = schema.safeParse(extractJson(await callProvider(spec, req, env)))
      if (!parsed.success) throw new ProviderError(`unexpected JSON shape: ${parsed.error.issues[0]?.message ?? ''}`)
      await record(env, spec, 'ok', undefined, true)
      return { ...base, ok: true, ms: Date.now() - started }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      await recordFailure(env, spec, e)
      return { ...base, ok: false, ms: Date.now() - started, error: e instanceof RateLimitError && !e.retryAt ? 'Rate limited (free quota used up for now)' : msg.slice(0, 200) }
    }
  }))
}
