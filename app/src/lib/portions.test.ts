import { describe, expect, it } from 'vitest'
import type { Food } from '../db/db'
import { labelledGrams, mlUnit, usualPortion } from './portions'

const food = (portions: [string, number][]): Food =>
  ({ id: 'x', name: 'x', source: 'label', per100: {}, portions: portions.map(([label, grams]) => ({ label, grams })) })

describe('labelledGrams', () => {
  it('uses the label scoop instead of the AI guess', () => {
    expect(labelledGrams(food([['1 scoop', 36]]), 1, 'scoop')).toBe(36)
    expect(labelledGrams(food([['1 scoop', 36]]), 2, 'scoops')).toBe(72)
  })
  it('matches sizes and spelled-out units', () => {
    const banana = food([['1 cup, mashed', 225], ['1 medium (7" to 7-7/8" long)', 118], ['1 large (8" to 8-7/8" long)', 136]])
    expect(labelledGrams(banana, 2, 'large bananas')).toBe(272)
    expect(labelledGrams(food([['1 tbsp', 16]]), 1, 'tablespoon')).toBe(16)
    expect(labelledGrams(food([['1 glass (250 ml)', 250]]), 1, 'glass (250 ml)')).toBe(250)
  })
  it('leaves grams, ml and unknown units to the AI', () => {
    expect(labelledGrams(food([['100 ml', 100]]), 250, 'ml')).toBeUndefined()
    expect(labelledGrams(food([['1 scoop', 36]]), 1, 'bowl')).toBeUndefined()
  })
})

describe('mlUnit', () => {
  it('derives grams per ml from a labelled volume', () => {
    expect(mlUnit([{ label: '1 cup', grams: 244 }, { label: '1 glass (250 ml)', grams: 258 }])).toEqual({ label: 'ml', grams: 1.032 })
    expect(mlUnit([{ label: '1 cup', grams: 244 }])).toBeUndefined()
  })
})

it('starts on a medium one, not a mashed cup', () => {
  const food: Food = { id: 'b', name: 'Bananas, raw', source: 'usda', per100: {}, portions: [{ label: '1 cup, mashed', grams: 225 }, { label: '1 medium (7" long)', grams: 118 }] }
  expect(usualPortion(food)?.grams).toBe(118)
  expect(usualPortion({ ...food, portions: [] })).toBeUndefined()
})
