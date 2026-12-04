// Remembers how you corrected the AI, so the next photo of the same dish starts from your choice:
// the food you matched it to (or that you preferred the AI's own estimate), and the grams you logged.
// Stored as one synced setting, so it's backed up and survives a reinstall.
import { getSetting, setSetting, type Food } from '../db/db'

export interface Learned {
  /** The food you matched this name to, or undefined if you used the AI's estimate. */
  food?: Food
  useAi: boolean
  grams: number
  at: number
}
type Memory = Record<string, Learned>

const KEY = 'aiMemory'
/** Enough for every dish you eat regularly; the oldest are dropped first. */
const MAX_ENTRIES = 150

export const memoryKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** A copy small enough to keep many of: only the first few portions. */
const slim = (f: Food): Food => ({ ...f, portions: f.portions.slice(0, 3) })

export async function loadMemory(): Promise<Memory> {
  return (await getSetting<Memory>(KEY)) ?? {}
}

/** What you did last time for an AI item, looked up by its name and then its search term. */
export function recall(mem: Memory, ...names: (string | undefined)[]): Learned | undefined {
  for (const n of names) {
    const hit = n && mem[memoryKey(n)]
    if (hit) return hit
  }
  return undefined
}

export async function remember(items: { names: (string | undefined)[]; food?: Food; useAi: boolean; grams: number }[]) {
  if (!items.length) return
  const mem = await loadMemory()
  const at = Date.now()
  for (const it of items) {
    const entry: Learned = { food: it.useAi || !it.food ? undefined : slim(it.food), useAi: it.useAi, grams: Math.round(it.grams), at }
    for (const n of it.names) if (n && memoryKey(n)) mem[memoryKey(n)] = entry
  }
  const kept = Object.entries(mem).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ENTRIES)
  await setSetting(KEY, Object.fromEntries(kept))
}
