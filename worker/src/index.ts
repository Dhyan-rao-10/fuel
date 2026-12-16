import { Hono } from 'hono'
import { z } from 'zod'
import { AllProvidersFailed, runChain, testProviders, usageReport } from './ai/chain'
import { connectLaptop } from './ai/laptopClient'
import { lookupDish, lookupRequestSchema } from './ai/lookup'
import { LABEL_SYSTEM, MEAL_SYSTEM, mealUserText, SUGGEST_SYSTEM, suggestUserText } from './ai/prompts'
import { imageSchema, labelSchema, mealSchema, suggestRequestSchema, suggestSchema } from './ai/schemas'
import type { Env } from './env'
import { pull, push, pushSchema } from './sync'

const app = new Hono<{ Bindings: Env }>()

app.get('/api/health', (c) => c.json({ ok: true }))

/** Constant-time comparison so the token can't be guessed byte by byte from timing. */
function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b)
  let diff = ea.length ^ eb.length
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0)
  return diff === 0
}

app.use('/api/*', async (c, next) => {
  const expected = c.env.APP_TOKEN
  if (!expected || expected.length < 16) return c.json({ error: 'Server is missing APP_TOKEN (set it with wrangler secret put APP_TOKEN).' }, 500)
  const got = c.req.header('Authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  if (!safeEqual(got, expected)) return c.json({ error: 'Wrong app token. Check it in Settings.' }, 401)
  await next()
})

async function body<T>(c: { req: { json: () => Promise<unknown> } }, schema: z.ZodType<T>): Promise<T | Response> {
  let json: unknown
  try { json = await c.req.json() } catch { return Response.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  const r = schema.safeParse(json)
  return r.success ? r.data : Response.json({ error: `Invalid request: ${r.error.issues[0]?.message}` }, { status: 400 })
}

function aiError(e: unknown): Response {
  if (e instanceof AllProvidersFailed) {
    console.log(JSON.stringify({ event: 'ai_failed', attempts: e.attempts }))
    return Response.json({ error: e.attempts.length ? 'The AI services are busy or out of free quota right now. Try again later, or search instead.' : e.message, attempts: e.attempts }, { status: 503 })
  }
  throw e
}

app.post('/api/ai/meal', async (c) => {
  const b = await body(c, z.object({ image: imageSchema.optional(), text: z.string().max(2000).optional() }).refine((v) => v.image || v.text?.trim(), 'Send a photo or a description'))
  if (b instanceof Response) return b
  try {
    const { data, provider } = await runChain(c.env, { system: MEAL_SYSTEM, text: mealUserText(b.text, !!b.image), image: b.image }, mealSchema)
    return c.json({ ...data, provider })
  } catch (e) {
    return aiError(e)
  }
})

app.post('/api/ai/label', async (c) => {
  const b = await body(c, z.object({ image: imageSchema }))
  if (b instanceof Response) return b
  try {
    const { data, provider } = await runChain(c.env, { system: LABEL_SYSTEM, text: 'Read this nutrition label.', image: b.image }, labelSchema)
    if ('error' in data) return c.json({ error: "Couldn't read a nutrition table in that photo. Try a closer, straighter shot." }, 422)
    return c.json({ ...data, provider })
  } catch (e) {
    return aiError(e)
  }
})

// "How can I get 350 more calories for breakfast?": ideas based on today's log and targets.
app.post('/api/ai/suggest', async (c) => {
  const b = await body(c, suggestRequestSchema)
  if (b instanceof Response) return b
  try {
    const { data, provider } = await runChain(c.env, { system: SUGGEST_SYSTEM, text: suggestUserText(b), patience: 2 }, suggestSchema)
    return c.json({ ...data, provider })
  } catch (e) {
    return aiError(e)
  }
})

// A restaurant or brand dish named by the user: its listed nutrition from the web.
app.post('/api/ai/lookup', async (c) => {
  const b = await body(c, lookupRequestSchema)
  if (b instanceof Response) return b
  try {
    return c.json(await lookupDish(c.env, b.brand, b.dish))
  } catch (e) {
    return aiError(e)
  }
})

app.get('/api/ai/usage', async (c) => c.json({ providers: await usageReport(c.env) }))

// One tiny text request to each configured provider, to see which ones work right now.
app.post('/api/ai/test', async (c) => c.json({
  results: await testProviders(c.env, { system: MEAL_SYSTEM, text: mealUserText('1 boiled egg', false) }, mealSchema),
}))

// The helper on your laptop (laptop/fuel-laptop.mjs) connects here and waits for AI requests.
app.get('/api/laptop/connect', async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Expected a WebSocket' }, 426)
  if (!c.env.LAPTOP) return c.json({ error: 'This server has no laptop connection set up.' }, 501)
  return connectLaptop(c.env.LAPTOP, c.req.raw)
})

app.post('/api/sync/push', async (c) => {
  const b = await body(c, pushSchema)
  if (b instanceof Response) return b
  return c.json(await push(c.env, b.changes))
})

app.get('/api/sync/pull', async (c) => {
  const since = Number(c.req.query('since') ?? 0)
  if (!Number.isFinite(since) || since < 0) return c.json({ error: 'bad since' }, 400)
  return c.json(await pull(c.env, since))
})

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

// Everything else is the app (static assets, SPA fallback).
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw))

export default app
