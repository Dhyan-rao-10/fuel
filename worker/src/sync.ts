import { z } from 'zod'
import type { Env } from './env'

const TABLES = ['entries', 'foods', 'recipes', 'meals', 'favorites', 'weights', 'days', 'checkins', 'settings'] as const

export const pushSchema = z.object({
  changes: z.array(z.object({
    t: z.enum(TABLES),
    id: z.string().min(1).max(200),
    updatedAt: z.number().int().nonnegative(),
    data: z.record(z.string(), z.unknown()),
  })).max(500),
})

const PAGE = 500

/** Upsert, keeping whichever version has the newer updatedAt. */
export async function push(env: Env, changes: z.infer<typeof pushSchema>['changes']) {
  if (changes.length === 0) return { accepted: 0 }
  // The pull cursor must strictly increase: each write gets a server_ts above every existing one
  // (time-based when the clock allows). Using the clock alone gave two pushes in the same
  // millisecond overlapping values, and a device that had pulled in between skipped a row.
  const now = Date.now() * 1000
  const stmt = env.DB.prepare(
    `INSERT INTO records (tbl, id, data, updated_at, server_ts)
     VALUES (?1, ?2, ?3, ?4, MAX(?5, (SELECT COALESCE(MAX(server_ts), 0) + 1 FROM records)))
     ON CONFLICT(tbl, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at,
       server_ts = MAX(?5, (SELECT COALESCE(MAX(server_ts), 0) + 1 FROM records))
     WHERE excluded.updated_at > records.updated_at`,
  )
  await env.DB.batch(changes.map((c) => stmt.bind(c.t, c.id, JSON.stringify(c.data), c.updatedAt, now)))
  return { accepted: changes.length }
}

export async function pull(env: Env, since: number) {
  const { results } = await env.DB.prepare(
    'SELECT tbl, id, data, updated_at, server_ts FROM records WHERE server_ts > ? ORDER BY server_ts LIMIT ?',
  ).bind(since, PAGE).all<{ tbl: string; id: string; data: string; updated_at: number; server_ts: number }>()
  return {
    changes: results.map((r) => ({ t: r.tbl, id: r.id, updatedAt: r.updated_at, data: JSON.parse(r.data) })),
    cursor: results.length ? results[results.length - 1].server_ts : since,
    more: results.length === PAGE,
  }
}
