import { afterEach, describe, expect, it, vi } from 'vitest'
import app from '../src/index'
import { fakeD1 } from './fakeD1'

const TOKEN = 'test-token-0123456789abcdef'
const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }
const env = (extra: Record<string, string> = {}) => ({
  DB: fakeD1(), APP_TOKEN: TOKEN, AI_CHAIN: 'mock:dish', ALLOW_MOCK: '1', ASSETS: { fetch: async () => new Response('app') }, ...extra,
})
const ask = (e: ReturnType<typeof env>) => app.request('/api/ai/lookup', {
  method: 'POST', headers: auth, body: JSON.stringify({ brand: 'California Burrito', dish: 'Mexican Paneer Rice Bowl (Regular)' }),
}, e).then(async (r) => ({ status: r.status, json: (await r.json()) as Record<string, unknown> }))

const LISTING = 'https://www.fatsecret.co.in/calories-nutrition/california-burrito/mexican-paneer-rice-bowl/1-serving'
function stubSearch(urls: string[]) {
  const search = vi.fn(async () => Response.json({ results: urls.map((url) => ({ title: 'Mexican Paneer Rice Bowl', url, content: 'Cals 792 Fat 31g Carbs 98g Prot 36g' })) }))
  vi.stubGlobal('fetch', search)
  return search
}
afterEach(() => vi.unstubAllGlobals())

describe('dish lookup', () => {
  it('says why when web lookup is not set up', async () => {
    const { json } = await ask(env())
    expect(json.found).toBe(false)
    expect(json.reason).toMatch(/Tavily/)
  })

  it('finds the listed nutrition, cites the page, and caches it', async () => {
    const search = stubSearch([LISTING])
    const e = env({ TAVILY_API_KEY: 'tvly-test' })
    const first = await ask(e)
    expect(first.json).toMatchObject({ found: true, kcal: 792, protein: 36, url: LISTING, provider: 'mock:dish' })
    const second = await ask(e)
    expect(second.json).toMatchObject({ found: true, kcal: 792, cached: true })
    expect(search).toHaveBeenCalledTimes(1)
  })

  it('treats a 0 weight or fibre as not listed', async () => {
    stubSearch([LISTING])
    const { json } = await ask(env({ TAVILY_API_KEY: 'tvly-test', AI_CHAIN: 'mock:dishzero' }))
    expect(json).toMatchObject({ found: true, servingGrams: null, fiber: null })
  })

  it('treats all-zero protein, carbs and fat as not listed', async () => {
    stubSearch([LISTING])
    const { json } = await ask(env({ TAVILY_API_KEY: 'tvly-test', AI_CHAIN: 'mock:dishkcal' }))
    expect(json).toMatchObject({ found: true, kcal: 601, servingGrams: 215, protein: null, carbs: null, fat: null })
  })

  it('drops a cited link that was not in the search results', async () => {
    stubSearch(['https://example.com/other-page'])
    const { json } = await ask(env({ TAVILY_API_KEY: 'tvly-test' }))
    expect(json).toMatchObject({ found: true, url: null })
  })

  it('reports not found without inventing numbers', async () => {
    stubSearch([LISTING])
    const { json } = await ask(env({ TAVILY_API_KEY: 'tvly-test', AI_CHAIN: 'mock:nodish' }))
    expect(json.found).toBe(false)
  })
})
