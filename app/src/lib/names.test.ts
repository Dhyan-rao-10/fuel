import { describe, expect, it } from 'vitest'
import { listNames, shortName, shownAmount, shownName, tidyPortion } from './names'

const usda = (name: string, category = '') => shownName({ name, source: 'usda', category })

describe('shownName', () => {
  it('shortens everyday database names', () => {
    expect(usda('Egg, whole, cooked, hard-boiled').name).toBe('Boiled egg')
    expect(usda('Bananas, raw').name).toBe('Banana')
    expect(usda('Milk, whole, 3.25% milkfat, with added vitamin D').name).toBe('Whole milk')
    expect(usda('Peanut butter, smooth style, with salt').name).toBe('Peanut butter')
  })
  it('keeps raw and cooked grains apart, because the calories differ by three times', () => {
    expect(usda('Rice, brown, long-grain, cooked', 'Cereal Grains and Pasta')).toEqual({ name: 'Brown rice', detail: 'long-grain, cooked' })
    expect(usda('Rice, brown, long-grain, raw', 'Cereal Grains and Pasta').name).toBe('Brown rice, raw')
  })
  it('puts what was left out in the detail', () => {
    expect(shownName({ name: 'Lemon rice (Pulihora, Elumichai sadam, Chitranna)', source: 'indb' })).toEqual({ name: 'Lemon rice', detail: 'Pulihora, Elumichai sadam, Chitranna' })
    expect(shownName({ name: 'Vegetable pulao (home-style)', source: 'home' })).toEqual({ name: 'Vegetable pulao', detail: undefined })
  })
  it('drops the serving from pack names but leaves names you or a restaurant wrote', () => {
    expect(shortName({ name: 'Protein Isolate Chocolate (1 serving (36g))', source: 'off' })).toBe('Protein Isolate Chocolate')
    expect(shortName({ name: 'Paneer Rice Bowl (Regular)', source: 'web' })).toBe('Paneer Rice Bowl (Regular)')
    expect(shortName({ name: 'My oats (2 scoops)', source: 'custom' })).toBe('My oats (2 scoops)')
  })
})

describe('amounts', () => {
  it('counts eggs as eggs', () => {
    expect(shownAmount({ name: 'Egg, whole, cooked, hard-boiled' }, { qty: 2, grams: 100, portionLabel: '1 large' })).toBe('2 eggs')
    expect(shownAmount({ name: 'Egg, white, raw, fresh' }, { qty: 1, grams: 33, portionLabel: '1 large' })).toBe('1 white')
  })
  it('drops inches but keeps weights', () => {
    expect(tidyPortion('1 medium (7" to 7-7/8" long)')).toBe('1 medium')
    expect(tidyPortion('1 glass (250 ml)')).toBe('1 glass (250 ml)')
  })
  it('joins names like a sentence', () => {
    expect(listNames(['Boiled egg', 'Egg white', 'Banana'])).toBe('Boiled egg, egg white and banana')
  })
})
