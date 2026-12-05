import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import foodsJson from '../../public/data/foods.json?raw'
import { bestMatch, searchFoods, wordCoverage } from './foodIndex'

beforeAll(() => {
  vi.stubGlobal('fetch', async () => new Response(foodsJson))
})

describe('wordCoverage', () => {
  it('counts words found in the name or aliases', () => {
    expect(wordCoverage('toor dal', 'Mixed dal')).toBe(0.5)
    expect(wordCoverage('toor dal', 'Pigeon peas, cooked', 'toor dal arhar')).toBe(1)
    expect(wordCoverage('chapatis', 'Chapati/Roti')).toBe(1)
  })
})

/** What the AI typically returns for common home food, with its kcal per 100 g estimate. */
const CASES: [query: string, aiKcalPer100: number, expected: RegExp][] = [
  ['toor dal', 120, /pigeon peas.*cooked/i],
  ['chapati', 280, /chapati/i],
  ['curd', 65, /yogurt|curd/i],
  ['chaas', 40, /buttermilk/i],
  ['chole', 160, /chickpea|chana|chole/i],
  ['white rice', 130, /rice/i],
  ['boiled egg', 155, /egg.*boiled|boiled egg/i],
  ['ghee', 880, /butter oil|ghee/i],
  ['rajma', 140, /rajma|kidney/i],
  ['poha', 180, /poha/i],
  ['banana', 90, /^bananas, raw/i],
  ['whey protein', 390, /whey|protein powder/i],
  ['Akshay Kalpa milk', 60, /^akshayakalpa organic cow milk/i],
  ['Super You fermented yeast protein powder (chocolate)', 400, /^superyou chocolate/i],
  ['large bananas', 89, /^bananas, raw/i],
  ['peanut butter', 590, /^peanut butter/i],
  // What the AI said for 260 g of home veg rice (390 kcal)
  ['Vegetable fried rice / pulao', 150, /home-style/i],
]

describe('searchFoods', () => {
  it.each([
    ['roti', /^chapati\/roti/i],
    ['curd', /^yogurt, plain/i],
    ['banana', /^bananas, raw/i],
    ['toor dal', /^pigeon peas.*cooked/i],
    ['white rice', /^boiled rice/i],
    ['paneer', /^paneer \(full-fat\)/i],
    ['fried paneer', /^paneer, shallow fried/i],
    ['vegetable rice', /home-style/i],
    ['rice vegetable', /home-style/i],
    ['veg pulao', /^vegetable pulao \(home-style\)/i],
    ['veg fried rice', /^vegetable fried rice \(home-style\)/i],
    ['akshayakalpa milk', /^akshayakalpa organic cow milk/i],
    ['yeast protein', /^superyou/i],
    ['peanut butter', /^peanut butter, smooth style, with salt/i],
    ['large banana', /^bananas, raw/i],
  ])('puts the everyday staple first for "%s"', async (q, expected) => {
    expect((await searchFoods(q, 1))[0]?.food.name).toMatch(expected)
  })
})

describe('bestMatch', () => {
  it.each(CASES)('%s', async (q, kcal, expected) => {
    const hit = await bestMatch(q, kcal)
    expect(hit?.food.name).toMatch(expected)
  })

  it('returns nothing when no word matches', async () => {
    expect(await bestMatch('zzqx flurb', 100)).toBeUndefined()
  })
})
