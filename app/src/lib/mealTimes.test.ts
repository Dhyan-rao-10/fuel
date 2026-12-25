import { describe, expect, it } from 'vitest'
import type { Food, LogEntry, Meal } from '../db/db'
import { guessMeal, learnTimes } from './mealTimes'
import { usualMeal } from './usualMeal'

const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime()
const e = (day: number, meal: Meal, h: number) => ({ date: `2026-12-${String(day).padStart(2, '0')}`, meal, createdAt: at(day, h) })
const late = [1, 2, 3, 4, 5].flatMap((d) => [e(d, 'breakfast', 12), e(d, 'lunch', 16), e(d, 'snacks', 19), e(d, 'dinner', 23)])

describe('guessMeal', () => {
  it('uses ordinary times before there is anything to learn from', () => {
    const t = learnTimes([])
    expect(guessMeal(t, new Date(2026, 11, 9, 8))).toBe('breakfast')
    expect(guessMeal(t, new Date(2026, 11, 9, 13))).toBe('lunch')
    expect(guessMeal(t, new Date(2026, 11, 9, 21))).toBe('dinner')
  })
  it('learns a late eater', () => {
    const t = learnTimes(late)
    expect(guessMeal(t, new Date(2026, 11, 9, 13))).toBe('breakfast')
    expect(guessMeal(t, new Date(2026, 11, 9, 16))).toBe('lunch')
    expect(guessMeal(t, new Date(2026, 11, 9, 19))).toBe('snacks')
    expect(guessMeal(t, new Date(2026, 11, 10, 0, 30))).toBe('dinner')
  })
  it('moves on to the next meal once this one is done', () => {
    const t = learnTimes(late)
    expect(guessMeal(t, new Date(2026, 11, 9, 13, 50), [e(9, 'breakfast', 12)])).toBe('lunch')
    expect(guessMeal(t, new Date(2026, 11, 9, 12, 30), [e(9, 'breakfast', 12)])).toBe('breakfast')
  })
  it('ignores days filled in afterwards', () => {
    const filledIn = [1, 2, 3, 4, 5].map((d) => ({ ...e(d, 'breakfast', 9), createdAt: at(d + 1, 22) }))
    expect(guessMeal(learnTimes(filledIn), new Date(2026, 11, 9, 22))).toBe('dinner')
  })
})

describe('usualMeal', () => {
  const food = (id: string): Food => ({ id, name: id, source: 'usda', per100: { kcal: 100 }, portions: [] })
  const log = (day: number, id: string, grams = 100): LogEntry => ({ ...e(day, 'breakfast', 9), id: `${day}${id}`, food: food(id), grams, qty: grams, portionLabel: 'g', updatedAt: 0 })
  it('is what you have at least half the time, at last time\'s amount', () => {
    const u = usualMeal([1, 2, 3, 4].flatMap((d) => [log(d, 'egg', d * 10), ...(d === 2 ? [log(d, 'cake')] : [])]), 'breakfast')!
    expect(u.kind).toBe('usual')
    expect(u.items.map((i) => [i.food.id, i.amount.grams])).toEqual([['egg', 40]])
  })
  it('does not add up foods you swap for each other', () => {
    const days = [1, 2, 3, 4, 5, 6].flatMap((d) => [log(d, 'paneer'), log(d, d % 2 ? 'pulao' : 'rice')])
    expect(usualMeal(days, 'breakfast')!.items.map((i) => i.food.id)).toEqual(['paneer', 'rice'])
  })
  it('falls back to last time when nothing repeats', () => {
    const u = usualMeal([log(1, 'a'), log(2, 'b'), log(3, 'c'), log(3, 'd')], 'breakfast')!
    expect(u).toMatchObject({ kind: 'last', date: '2026-12-03' })
    expect(u.items).toHaveLength(2)
  })
  it('offers nothing without history', () => expect(usualMeal([], 'lunch')).toBeUndefined())
})
