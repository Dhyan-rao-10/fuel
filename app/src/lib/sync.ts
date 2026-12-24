import type { EntityTable } from 'dexie'
import { db, getSetting, LOCAL_SETTING_PREFIX, onLocalWrite, setSetting, SETTING, SYNCED_TABLES, type Synced, type SyncedTable } from '../db/db'
import { api, serverConfig } from './api'

export interface SyncState {
  /** Local updatedAt high-water mark already pushed. */
  pushedUpTo: number
  /** Server cursor (server-side write time) already pulled. */
  pulledUpTo: number
  lastSyncAt?: number
  lastError?: string
}

interface Change {
  t: SyncedTable
  id: string
  updatedAt: number
  data: Synced
}

const table = (t: SyncedTable) => db[t] as unknown as EntityTable<Synced, 'id'>

let running: Promise<SyncState> | null = null
const listeners = new Set<(s: SyncState) => void>()
export function onSyncState(fn: (s: SyncState) => void) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export async function getSyncState(): Promise<SyncState> {
  return (await getSetting<SyncState>(SETTING.syncState)) ?? { pushedUpTo: 0, pulledUpTo: 0 }
}

/**
 * Two-way sync with the Worker's D1 database. Push rows changed since the last push, then pull
 * rows the server received since the last pull. Conflicts: newest updatedAt wins (one user, so
 * real conflicts are rare).
 */
export function syncNow(): Promise<SyncState> {
  running ??= (async () => {
    const state = await getSyncState()
    try {
      if (!(await serverConfig())) return state

      // push
      const changes: Change[] = []
      let maxLocal = state.pushedUpTo
      for (const t of SYNCED_TABLES) {
        const rows = await table(t).where('updatedAt').above(state.pushedUpTo).toArray()
        for (const r of rows) {
          if (t === 'settings' && r.id.startsWith(LOCAL_SETTING_PREFIX)) continue
          changes.push({ t, id: r.id, updatedAt: r.updatedAt, data: r })
          maxLocal = Math.max(maxLocal, r.updatedAt)
        }
      }
      for (let i = 0; i < changes.length; i += 200) {
        await api('/api/sync/push', { method: 'POST', json: { changes: changes.slice(i, i + 200) } })
      }
      state.pushedUpTo = maxLocal

      // pull
      for (;;) {
        const res = await api<{ changes: Change[]; cursor: number; more: boolean }>(`/api/sync/pull?since=${state.pulledUpTo}`)
        for (const c of res.changes) {
          if (!(SYNCED_TABLES as readonly string[]).includes(c.t)) continue
          const local = await table(c.t).get(c.id)
          if (!local || local.updatedAt < c.updatedAt) await table(c.t).put(c.data)
        }
        state.pulledUpTo = res.cursor
        if (!res.more) break
      }
      // Pulled rows keep their own updatedAt, which may be above pushedUpTo; that only means a
      // harmless re-push next time, never a lost change.
      state.lastSyncAt = Date.now()
      state.lastError = undefined
    } catch (e) {
      state.lastError = e instanceof Error ? e.message : String(e)
    }
    await setSetting(SETTING.syncState, state)
    listeners.forEach((fn) => fn(state))
    return state
  })().finally(() => (running = null))
  return running
}

let timer: ReturnType<typeof setTimeout> | undefined
export function startAutoSync() {
  const schedule = (ms: number) => {
    clearTimeout(timer)
    timer = setTimeout(() => void flush(), ms)
  }
  const flush = async () => {
    clearTimeout(timer)
    timer = undefined
    await running // a sync that is already going may have started before the latest change
    await syncNow()
  }
  const off = onLocalWrite(() => schedule(4000))
  const onVisible = () => {
    if (document.visibilityState === 'visible') schedule(500)
    else if (timer) void flush() // leaving the app: back up what you just logged now, not next time
  }
  const onOnline = () => schedule(500)
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('online', onOnline)
  schedule(1500)
  return () => {
    off()
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('online', onOnline)
    clearTimeout(timer)
  }
}

/** Full backup as JSON (works with or without a server). */
export async function exportAll(): Promise<Blob> {
  const out: Record<string, unknown[]> = {}
  for (const t of SYNCED_TABLES) {
    out[t] = (await table(t).toArray()).filter((r) => !(t === 'settings' && r.id.startsWith(LOCAL_SETTING_PREFIX)))
  }
  return new Blob([JSON.stringify({ app: 'fuel', version: 1, exportedAt: new Date().toISOString(), tables: out })], { type: 'application/json' })
}

export async function importAll(file: Blob): Promise<number> {
  const json = JSON.parse(await file.text()) as { app?: string; tables?: Record<string, Synced[]> }
  if (json.app !== 'fuel' || !json.tables) throw new Error('This is not a Fuel backup file.')
  let n = 0
  for (const t of SYNCED_TABLES) {
    for (const row of json.tables[t] ?? []) {
      const local = await table(t).get(row.id)
      if (!local || local.updatedAt < row.updatedAt) {
        await table(t).put(row)
        n++
      }
    }
  }
  // Restored rows keep their old dates, which a normal backup would skip as already sent.
  await running
  await setSetting(SETTING.syncState, { ...(await getSyncState()), pushedUpTo: 0 })
  void syncNow()
  return n
}
