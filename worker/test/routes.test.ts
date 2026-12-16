import { describe, expect, it } from 'vitest'
import app from '../src/index'
import { fakeD1 } from './fakeD1'

const TOKEN = 'test-token-0123456789abcdef'
const env = () => ({ DB: fakeD1(), APP_TOKEN: TOKEN, AI_CHAIN: 'mock:ok', ALLOW_MOCK: '1', ASSETS: { fetch: async () => new Response('app') } })
const auth = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }

describe('routes', () => {
  it('needs the app token for the API', async () => {
    expect((await app.request('/api/ai/usage', {}, env())).status).toBe(401)
    expect((await app.request('/api/ai/usage', { headers: { Authorization: 'Bearer wrong' } }, env())).status).toBe(401)
    expect((await app.request('/api/ai/usage', { headers: auth }, env())).status).toBe(200)
  })

  it('serves the app without a token', async () => {
    const res = await app.request('/', {}, env())
    expect(await res.text()).toBe('app')
  })

  it('rejects bad request bodies', async () => {
    const e = env()
    expect((await app.request('/api/ai/meal', { method: 'POST', headers: auth, body: '{' }, e)).status).toBe(400)
    expect((await app.request('/api/ai/meal', { method: 'POST', headers: auth, body: '{}' }, e)).status).toBe(400)
    expect((await app.request('/api/sync/push', { method: 'POST', headers: auth, body: JSON.stringify({ changes: [{ t: 'nope', id: 'a', updatedAt: 1, data: {} }] }) }, e)).status).toBe(400)
  })

  it('logs a described meal through the chain', async () => {
    const res = await app.request('/api/ai/meal', { method: 'POST', headers: auth, body: JSON.stringify({ text: '2 rotis and dal' }) }, env())
    expect(res.status).toBe(200)
    const json = (await res.json()) as { items: unknown[]; provider: string }
    expect(json.provider).toBe('mock:ok')
    expect(json.items).toHaveLength(2)
  })

  it('suggests meals that can be logged', async () => {
    const ask = (body: object) => app.request('/api/ai/suggest', { method: 'POST', headers: auth, body: JSON.stringify(body) }, { ...env(), AI_CHAIN: 'mock:suggest' })
    const res = await ask({ question: '350 more calories for breakfast', context: 'Eaten: 388 kcal', previous: [{ question: 'a', answer: 'b' }] })
    expect(res.status).toBe(200)
    const json = (await res.json()) as { ideas: { items: { kcal: number }[] }[] }
    expect(json.ideas[0].items.reduce((s, i) => s + i.kcal, 0)).toBe(340)
    expect((await ask({ question: ' ', context: '' })).status).toBe(400)
  })

  it('syncs through the API', async () => {
    const e = env()
    const changes = [{ t: 'weights', id: '2026-12-04', updatedAt: 5, data: { id: '2026-12-04', kg: 60.8, updatedAt: 5 } }]
    expect((await app.request('/api/sync/push', { method: 'POST', headers: auth, body: JSON.stringify({ changes }) }, e)).status).toBe(200)
    const pulled = (await (await app.request('/api/sync/pull?since=0', { headers: auth }, e)).json()) as { changes: { data: { kg: number } }[] }
    expect(pulled.changes[0].data.kg).toBe(60.8)
  })
})
