import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { Food, LogEntry, Meal } from '../db/db'
import { summarise } from './recents'

const food = (id: string, name = id, source: Food['source'] = 'usda'): Food => ({ id, name, source, per100: { kcal: 100 }, portions: [] })
let n = 0
const entry = (date: string, meal: Meal, f: Food, grams: number): LogEntry =>
  ({ id: String(++n), date, meal, food: f, grams, qty: grams, portionLabel: 'g', aiEstimate: f.source === 'ai', createdAt: n, updatedAt: n })

const egg = food('egg'), rice = food('rice')

describe('summarise', () => {
  it('puts foods eaten at this meal on 3 or more days first, with the amount from last time at that meal', () => {
    const h = summarise([
      entry('2026-12-01', 'breakfast', egg, 100), entry('2026-12-02', 'breakfast', egg, 100), entry('2026-12-03', 'breakfast', egg, 150),
      entry('2026-12-04', 'dinner', egg, 50), entry('2026-12-04', 'dinner', rice, 200),
    ], 'breakfast')
    expect(h.usual.map((x) => [x.food.id, x.amount.grams])).toEqual([['egg', 150]])
    expect(h.recent.map((x) => x.food.id)).toEqual(['rice'])
    expect(h.last.get('egg')!.amount.grams).toBe(50)
  })

  it('needs three different days, not three servings', () => {
    const h = summarise([1, 2, 3].map(() => entry('2026-12-01', 'lunch', rice, 100)), 'lunch')
    expect(h.usual).toEqual([])
    expect(h.recent).toHaveLength(1)
  })

  it('treats AI estimates with the same name as one food, and leaves out unnamed quick adds', () => {
    const h = summarise([
      entry('2026-12-01', 'lunch', food('ai:1', 'Boiled egg white', 'ai'), 66),
      entry('2026-12-02', 'lunch', food('ai:2', 'boiled egg white', 'ai'), 99),
      entry('2026-12-02', 'lunch', food('quick:1', 'Quick add', 'quick'), 100),
    ])
    expect(h.recent.map((x) => x.amount.grams)).toEqual([99])
    expect(h.recent[0].ai).toBe(true)
  })
})
