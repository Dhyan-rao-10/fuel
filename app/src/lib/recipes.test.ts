import { describe, expect, it } from 'vitest'
import type { Food } from '../db/db'
import { recipeNutrition } from './recipes'

const food = (id: string, per100: Food['per100']): Food => ({ id, name: id, source: 'custom', per100, portions: [] })

describe('recipe maths', () => {
  const dal = food('toor dal raw', { kcal: 343, protein: 22, carbs: 63, fat: 1.5 })
  const ghee = food('ghee', { kcal: 900, protein: 0, carbs: 0, fat: 100 })

  it('spreads totals over the cooked weight', () => {
    // 200 g dry dal + 10 g ghee, cooked with water to 1000 g, 4 servings
    const n = recipeNutrition({ ingredients: [{ food: dal, grams: 200, label: '' }, { food: ghee, grams: 10, label: '' }], cookedGrams: 1000, servings: 4 })
    expect(n.total.kcal).toBeCloseTo(686 + 90)
    expect(n.per100.kcal).toBeCloseTo(77.6)
    expect(n.servingGrams).toBe(250)
    expect(n.perServing.kcal).toBeCloseTo(194)
    expect(n.perServing.protein).toBeCloseTo(11)
  })

  it('falls back to raw weight and drops nutrients some ingredients lack', () => {
    const salt = food('salt', { kcal: 0, sodium: 38758 })
    const n = recipeNutrition({ ingredients: [{ food: dal, grams: 100, label: '' }, { food: salt, grams: 5, label: '' }], servings: 1 })
    expect(n.cookedGrams).toBe(105)
    expect(n.total.kcal).toBeCloseTo(343)
    expect(n.total.sodium).toBeUndefined() // dal has no sodium value, so the total would be a guess
    expect(n.total.protein).toBeUndefined()
  })
})
