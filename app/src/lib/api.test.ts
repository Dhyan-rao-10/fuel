import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSetting, SETTING } from '../db/db'
import { aiMealFromText } from './api'

const meal = () => Response.json({ items: [{ name: 'Idli', grams: 80, kcal: 110 }] })
const dropped = () => Promise.reject(new TypeError('Load failed'))

describe('AI requests', () => {
  beforeEach(() => setSetting(SETTING.server, { token: 'x' }).then(() => {}))
  afterEach(() => vi.unstubAllGlobals())

  it('asks again when the connection drops while waiting', async () => {
    const fetch = vi.fn().mockImplementationOnce(dropped).mockImplementation(async () => meal())
    vi.stubGlobal('fetch', fetch)
    expect((await aiMealFromText('2 idlis')).items[0].name).toBe('Idli')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('gives up after three tries with a clear message', async () => {
    const fetch = vi.fn().mockImplementation(dropped)
    vi.stubGlobal('fetch', fetch)
    await expect(aiMealFromText('2 idlis')).rejects.toThrow(/connection dropped/)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('does not repeat a request the server refused or that took too long', async () => {
    const fetch = vi.fn().mockImplementation(async () => Response.json({ error: 'busy' }, { status: 503 }))
    vi.stubGlobal('fetch', fetch)
    await expect(aiMealFromText('2 idlis')).rejects.toThrow('busy')
    fetch.mockImplementation(() => Promise.reject(new DOMException('slow', 'TimeoutError')))
    await expect(aiMealFromText('2 idlis')).rejects.toThrow(/took too long/)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
