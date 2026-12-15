import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { runChain, testProviders, usageReport } from '../src/ai/chain'
import type { Env } from '../src/env'
import { Laptop, type LaptopReply } from '../src/laptop'
import { fakeD1 } from './fakeD1'

const schema = z.object({ items: z.array(z.object({ name: z.string() })) })
const req = { system: 's', text: 't' }
const MEAL = JSON.stringify({ items: [{ name: 'Idli' }] })

type Job = { id: string; model?: string; cancel?: boolean }

/** A connected laptop. `onJob` plays the helper's part and may answer through `reply`. */
function laptop(onJob?: (job: Job, reply: (r: object) => void) => void) {
  const sent: Job[] = []
  const ws = {
    readyState: 1,
    closed: undefined as number | undefined,
    deserializeAttachment: () => ({ since: Date.now() }),
    close(code: number) { this.closed = code; this.readyState = 3 },
    send(data: string) {
      const job = JSON.parse(data) as Job
      sent.push(job)
      onJob?.(job, (r) => queueMicrotask(() => obj.webSocketMessage(ws as never, JSON.stringify({ id: job.id, ...r }))))
    },
  }
  const sockets = onJob ? [ws] : []
  const obj = new Laptop({ setWebSocketAutoResponse() {}, getWebSockets: () => sockets, getWebSocketAutoResponseTimestamp: () => null } as never)
  const ns = { idFromName: () => 'id', get: () => ({ fetch: (u: string, init?: RequestInit) => obj.fetch(new Request(u, init)) }) }
  return { ws, sent, obj, env: { DB: fakeD1(), AI_CHAIN: 'laptop:opus,mock:ok', ALLOW_MOCK: '1', LAPTOP: ns } as unknown as Env }
}

beforeEach(() => {
  vi.stubGlobal('WebSocketRequestResponsePair', class {})
  vi.stubGlobal('WebSocket', { OPEN: 1 })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Claude on your laptop', () => {
  it('answers first while the laptop is on', async () => {
    const l = laptop((_job, reply) => { reply({ ack: true }); reply({ text: MEAL }) })
    expect(await runChain(l.env, req, schema)).toEqual({ data: { items: [{ name: 'Idli' }] }, provider: 'laptop:opus' })
    expect(l.sent[0]).toMatchObject({ model: 'opus', system: 's', text: 't' })
    expect((await usageReport(l.env))[0]).toMatchObject({ used: 1, online: true })
  })

  it('is skipped without counting as a failure while the laptop is off', async () => {
    const l = laptop()
    expect((await runChain(l.env, req, schema)).provider).toBe('mock:ok')
    expect((await usageReport(l.env))[0]).toMatchObject({ online: false, busy: false, exhausted: false, lastError: null })
    expect((await testProviders(l.env, req, schema))[0]).toMatchObject({ ok: false, error: expect.stringMatching(/off or asleep/) })
  })

  it('moves on within seconds when the laptop fell asleep mid-connection', async () => {
    vi.useFakeTimers()
    const l = laptop(() => {})
    const p = runChain(l.env, req, schema)
    await vi.advanceTimersByTimeAsync(4_000)
    expect((await p).provider).toBe('mock:ok')
    expect(l.ws.closed).toBe(4001)
  })

  it('waits for the plan limit to reset, not for the next day', async () => {
    const l = laptop((_job, reply) => reply({ kind: 'limit', error: 'limit reached', retryAt: Date.now() + 60_000 }))
    expect((await runChain(l.env, req, schema)).provider).toBe('mock:ok')
    expect((await usageReport(l.env))[0]).toMatchObject({ busy: true, exhausted: false })
    await runChain(l.env, req, schema)
    expect(l.sent).toHaveLength(1)
  })

  it('cancels a request that takes too long', async () => {
    vi.useFakeTimers()
    const l = laptop((job, reply) => { if (!job.cancel) reply({ ack: true }) })
    const p = l.obj.ask({ model: 'opus', ...req, timeoutMs: 12_000 })
    await vi.advanceTimersByTimeAsync(12_000)
    expect(await p).toMatchObject({ ok: false, kind: 'error', error: 'timed out after 12 s' } satisfies Partial<LaptopReply>)
    expect(l.sent.at(-1)).toMatchObject({ cancel: true })
  })
})
