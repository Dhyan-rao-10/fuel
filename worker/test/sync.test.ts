import { describe, expect, it } from 'vitest'
import type { Env } from '../src/env'
import { pull, push } from '../src/sync'
import { fakeD1 } from './fakeD1'

const env = () => ({ DB: fakeD1() }) as unknown as Env
const row = (id: string, updatedAt: number, extra: Record<string, unknown> = {}) =>
  ({ t: 'entries' as const, id, updatedAt, data: { id, updatedAt, ...extra } })

describe('sync', () => {
  it('round-trips pushed rows', async () => {
    const e = env()
    await push(e, [row('a', 1, { kcal: 100 }), row('b', 2)])
    const res = await pull(e, 0)
    expect(res.changes.map((c) => c.id)).toEqual(['a', 'b'])
    expect(res.changes[0].data).toMatchObject({ kcal: 100 })
    expect(res.more).toBe(false)
  })

  it('keeps the newer version when an older one arrives later', async () => {
    const e = env()
    await push(e, [row('a', 200, { kcal: 2 })])
    await push(e, [row('a', 100, { kcal: 1 })])
    const res = await pull(e, 0)
    expect(res.changes).toHaveLength(1)
    expect(res.changes[0].data).toMatchObject({ kcal: 2 })
  })

  it('only returns what changed after the cursor', async () => {
    const e = env()
    await push(e, [row('a', 1)])
    const first = await pull(e, 0)
    await push(e, [row('b', 2), row('a', 3, { deleted: 1 })])
    const second = await pull(e, first.cursor)
    expect(second.changes.map((c) => c.id).sort()).toEqual(['a', 'b'])
    expect(second.changes.find((c) => c.id === 'a')!.data).toMatchObject({ deleted: 1 })
    expect((await pull(e, second.cursor)).changes).toHaveLength(0)
  })

  it('pages large pulls without losing rows', async () => {
    const e = env()
    await push(e, Array.from({ length: 450 }, (_, i) => row(`x${i}`, i + 1)))
    await push(e, Array.from({ length: 450 }, (_, i) => row(`y${i}`, i + 1)))
    const seen = new Set<string>()
    let cursor = 0
    for (let pages = 0; pages < 5; pages++) {
      const res = await pull(e, cursor)
      res.changes.forEach((c) => seen.add(c.id))
      cursor = res.cursor
      if (!res.more) break
    }
    expect(seen.size).toBe(900)
  })
})
