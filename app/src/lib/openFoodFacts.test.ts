import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { offToFood } from './openFoodFacts'

describe('Open Food Facts conversion', () => {
  it('converts units and builds portions', () => {
    const f = offToFood('8901058000290', {
      product_name: 'Masala Oats',
      brands: 'Saffola, Marico',
      serving_size: '38 g',
      serving_quantity: '38',
      product_quantity: 500,
      quantity: '500 g',
      nutriments: {
        'energy-kcal_100g': 389, proteins_100g: 11.6, carbohydrates_100g: 64.5, fat_100g: 9.2,
        sodium_100g: 0.85, 'vitamin-c_100g': 0.012, 'vitamin-d_100g': 0.0000025,
      },
    })!
    expect(f.name).toBe('Masala Oats')
    expect(f.brand).toBe('Saffola')
    expect(f.per100.kcal).toBe(389)
    expect(f.per100.sodium).toBeCloseTo(850)
    expect(f.per100.vitC).toBeCloseTo(12)
    expect(f.per100.vitD).toBeCloseTo(2.5)
    expect(f.portions).toEqual([
      { label: '1 serving (38 g)', grams: 38 },
      { label: 'Whole pack (500 g)', grams: 500 },
    ])
  })

  it('falls back to kJ and salt', () => {
    const f = offToFood('1', { nutriments: { energy_100g: 1674, salt_100g: 1.25 } })!
    expect(f.per100.kcal).toBeCloseTo(400, 0)
    expect(f.per100.sodium).toBeCloseTo(500)
  })

  it('rejects products without energy', () => {
    expect(offToFood('1', { product_name: 'x', nutriments: {} })).toBeNull()
  })
})
