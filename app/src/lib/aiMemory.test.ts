import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { Food } from '../db/db'
import { loadMemory, memoryKey, recall, remember } from './aiMemory'

const paneer: Food = { id: 'off:1', name: 'Akshayakalpa Malai Paneer', source: 'label', per100: { kcal: 300 }, portions: [{ label: '1 cube', grams: 15 }] }

describe('AI memory', () => {
  it('normalises names', () => expect(memoryKey('  Paneer (fried)! ')).toBe('paneer fried'))

  it('remembers the food and grams you logged, under both names', async () => {
    await remember([{ names: ['Paneer cubes', 'paneer'], food: paneer, useAi: false, grams: 90.4 }])
    const mem = await loadMemory()
    expect(recall(mem, 'PANEER CUBES')?.food?.id).toBe('off:1')
    expect(recall(mem, 'something else', 'paneer')?.grams).toBe(90)
  })

  it('remembers when you preferred the AI estimate', async () => {
    await remember([{ names: ['Mom\'s sabzi'], food: paneer, useAi: true, grams: 150 }])
    const hit = recall(await loadMemory(), "mom's sabzi")
    expect(hit).toMatchObject({ useAi: true, grams: 150 })
    expect(hit?.food).toBeUndefined()
  })
})
