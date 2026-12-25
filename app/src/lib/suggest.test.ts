import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { LogEntry } from '../db/db'
import { amountText, dayContext, mealIn } from './suggest'

const entry = (meal: LogEntry['meal'], name: string, kcal: number, deleted?: 1): LogEntry => ({
  id: name, date: '2026-12-16', meal, grams: 100, qty: 1, portionLabel: '2 eggs (100 g)', createdAt: 0, updatedAt: 0, deleted,
  food: { id: name, name, source: 'usda', per100: { kcal, protein: 13, carbs: 1, fat: 11 }, portions: [] },
})

describe('asking what to eat', () => {
  it('tells the AI what was eaten and what is left', () => {
    const text = dayContext({
      entries: [entry('breakfast', 'Boiled egg', 155)], meal: 'breakfast', usual: ['Paneer'],
      targets: { kcal: 2760, protein: 122, carbs: 395, fat: 77 }, now: new Date(2026, 11, 16, 12, 50),
    })
    expect(text).toContain("Time now: 12:50. I'm asking about breakfast.")
    expect(text).toContain('Breakfast (155 kcal): Boiled egg, 2 eggs (100 g), 155 kcal')
    expect(text).toContain('Lunch: nothing logged')
    expect(text).toContain('Left today: 2605 kcal, protein 109 g')
    expect(text).toContain('Foods I usually eat: Paneer')
  })

  it('shows an amount in grams or as a serving', () => {
    const idli = { qty: 3, unit: 'pieces', grams: 120.4 }
    expect([amountText(idli, 'g'), amountText(idli, 'serving')]).toEqual(['120 g', '3 pieces'])
    expect(amountText({ ...idli, grams: 0 }, 'g')).toBe('3 pieces')
  })
})

it('knows which meal a question is about', () => {
  expect(mealIn('What should I have for dinner?')).toBe('dinner')
  expect(mealIn('a snack with protein')).toBe('snacks')
  expect(mealIn('lunch or dinner?')).toBeUndefined()
  expect(mealIn('what should I eat')).toBeUndefined()
})
