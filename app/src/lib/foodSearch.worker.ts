// Runs the food database search off the main thread: parsing the 2 MB database and building the
// index takes long enough on a phone to freeze typing if done on the UI thread.
import { loadFoodDb, searchDb } from './foodDb'

export interface SearchRequest { id: number; q: string; limit: number }
export type SearchResponse = { id: number; hits: import('./foodDb').DbHit[] } | { id: number; error: string }

self.onmessage = async (e: MessageEvent<SearchRequest>) => {
  const { id, q, limit } = e.data
  try {
    const hits = q ? searchDb(await loadFoodDb(), q, limit) : (await loadFoodDb(), [])
    self.postMessage({ id, hits } satisfies SearchResponse)
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies SearchResponse)
  }
}
