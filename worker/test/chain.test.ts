import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { AllProvidersFailed, runChain, usageReport } from '../src/ai/chain'
import type { Env } from '../src/env'
import { fakeD1 } from './fakeD1'

const schema = z.object({ items: z.array(z.object({ name: z.string() })) })
const req = { system: 's', text: 't' }
const env = (chain: string) => ({ DB: fakeD1(), AI_CHAIN: chain, ALLOW_MOCK: '1' }) as unknown as Env

describe('AI fallback chain', () => {
  it('uses the first provider that answers', async () => {
    const r = await runChain(env('mock:ok,mock:fail'), req, schema)
    expect(r.provider).toBe('mock:ok')
    expect(r.data.items[0].name).toBe('Chapati')
  })

  it('moves on from errors, rate limits and unusable output', async () => {
    const e = env('mock:ratelimit,mock:fail,mock:garbage,mock:ok')
    expect((await runChain(e, req, schema)).provider).toBe('mock:ok')
  })

  it('skips a rate-limited provider for the rest of the day', async () => {
    const e = env('mock:ratelimit,mock:ok')
    await runChain(e, req, schema)
    const report = await usageReport(e)
    expect(report.find((p) => p.model === 'ratelimit')).toMatchObject({ exhausted: true })
    expect(report.find((p) => p.model === 'ok')).toMatchObject({ used: 1, exhausted: false })
  })

  it('cools down an overloaded provider, but only retries plain errors', async () => {
    const e = env('mock:busy,mock:fail,mock:ok')
    await runChain(e, req, schema)
    const report = await usageReport(e)
    expect(report.find((p) => p.model === 'busy')).toMatchObject({ busy: true })
    expect(report.find((p) => p.model === 'fail')).toMatchObject({ busy: false, exhausted: false })
    expect(report.find((p) => p.model === 'busy')!.lastError).toMatch(/503/)
  })

  it('pauses a per-minute limit for the seconds it asks for, not for the day', async () => {
    const limited = () => new Response('Rate limit reached', { status: 429, headers: { 'retry-after': '7' } })
    vi.stubGlobal('fetch', vi.fn(async () => limited()))
    try {
      const e = { ...env('groq:q,mock:ok'), GROQ_API_KEY: 'k' } as Env
      expect((await runChain(e, req, schema)).provider).toBe('mock:ok')
      expect((await usageReport(e))[0]).toMatchObject({ exhausted: false, busy: true })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reports every attempt when all fail', async () => {
    const err = await runChain(env('mock:fail,mock:ratelimit'), req, schema).catch((e) => e)
    expect(err).toBeInstanceOf(AllProvidersFailed)
    expect((err as AllProvidersFailed).attempts).toHaveLength(2)
  })

  it('asks the next provider when one is slow, and rests the slow one', async () => {
    vi.useFakeTimers()
    try {
      const e = env('mock:slow,mock:ok')
      const started = Date.now()
      const answer = runChain(e, req, schema)
      await vi.advanceTimersByTimeAsync(4_900)
      expect((await usageReport(e)).find((p) => p.model === 'ok')).toMatchObject({ used: 0 })
      await vi.advanceTimersByTimeAsync(200)
      expect((await answer).provider).toBe('mock:ok')
      expect(Date.now() - started).toBeLessThan(6_000)
      expect((await usageReport(e))[0]).toMatchObject({ model: 'slow', busy: true })
    } finally {
      vi.useRealTimers()
    }
  })

  it('still uses a slow provider when it is the only one that works', async () => {
    vi.useFakeTimers()
    try {
      const answer = runChain(env('mock:slow,mock:fail'), req, schema)
      await vi.advanceTimersByTimeAsync(21_000)
      expect((await answer).provider).toBe('mock:slow')
    } finally {
      vi.useRealTimers()
    }
  })

  it('tries a resting provider again when nothing else works', async () => {
    const e = env('mock:busy,mock:fail')
    await runChain(e, req, schema).catch(() => {})
    const err = (await runChain(e, req, schema).catch((x) => x)) as AllProvidersFailed
    expect(err.attempts.map((a) => a.split(': ')[0])).toEqual(['mock:fail', 'mock:busy'])
  })

  it('says so when nothing is configured', async () => {
    const e = { DB: fakeD1(), AI_CHAIN: 'gemini:x' } as unknown as Env
    await expect(runChain(e, req, schema)).rejects.toThrow(/No AI provider is configured/)
  })
})
