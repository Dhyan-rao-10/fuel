import { beforeEach, describe, expect, it } from 'vitest'
import { loadDraft, saveDraft } from './draft'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  Object.assign(globalThis, { localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  } })
})

describe('describe draft', () => {
  it('comes back until it is cleared', () => {
    saveDraft('2 rotis and dal', 1000)
    expect(loadDraft(2000)).toBe('2 rotis and dal')
    saveDraft('')
    expect(loadDraft(2000)).toBe('')
  })
  it('is forgotten the next day', () => {
    saveDraft('2 rotis', 0)
    expect(loadDraft(13 * 3_600_000)).toBe('')
  })
  it('survives broken storage', () => {
    store.set('fuel.describeDraft', '{oops')
    expect(loadDraft()).toBe('')
  })
})
