import { describe, expect, it } from 'vitest'
import { scale } from './nutrients'
import { listedFood } from './restaurant'

const bowl = {
  found: true as const, name: 'Mexican Paneer Rice Bowl', brand: 'California Burrito', size: 'Regular',
  kcal: 792, protein: 36, carbs: 98, fat: 31, source: 'FatSecret India', servingGrams: undefined, pieces: undefined, fiber: undefined, url: undefined, country: 'India',
}

describe('listedFood', () => {
  it('keeps the listed serving exact, using the AI portion when no weight is listed', () => {
    const f = listedFood(bowl, 450)
    expect(f).toMatchObject({ id: 'web:california-burrito-mexican-paneer-rice-bowl-regular', name: 'Mexican Paneer Rice Bowl (Regular)', brand: 'California Burrito', source: 'web' })
    expect(f.portions).toEqual([{ label: '1 regular', grams: 450 }])
    const n = scale(f.per100, 450)
    expect(n.kcal).toBeCloseTo(792)
    expect(n.protein).toBeCloseTo(36)
  })

  it('uses the listed weight when there is one, and does not repeat the size', () => {
    const f = listedFood({ ...bowl, name: 'Mexican Paneer Rice Bowl (Regular)', servingGrams: 520 }, 450)
    expect(f.name).toBe('Mexican Paneer Rice Bowl (Regular)')
    expect(f.portions[0].grams).toBe(520)
    expect(scale(f.per100, 520).kcal).toBeCloseTo(792)
  })

  it('adds a slice portion when the listing says how many pieces', () => {
    const pizza = listedFood({ ...bowl, brand: "Domino's", name: 'Farmhouse Pizza', size: 'Medium', kcal: 1239, pieces: 6, servingGrams: 540 }, 300)
    expect(pizza.portions).toEqual([{ label: '1 medium', grams: 540 }, { label: '1 slice', grams: 90 }])
    expect(scale(pizza.per100, 180).kcal).toBeCloseTo(413, 0)
  })
})
