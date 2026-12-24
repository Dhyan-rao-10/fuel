import { describe, expect, it } from 'vitest'
import { addDays } from './dates'
import { weeklyPace, weightProblem } from './trend'

const days = (n: number, kg: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ date: addDays('2026-12-01', i), kg: kg(i) }))

describe('weeklyPace', () => {
  it('reads a steady gain exactly, with no lag', () => expect(weeklyPace(days(21, (i) => 60 + i * 0.05), '2026-12-21')).toBeCloseTo(0.35, 5))
  it('sees through day-to-day swings', () => expect(weeklyPace(days(21, (i) => 60 + i * 0.05 + (i % 2 ? 0.4 : -0.4)), '2026-12-21')).toBeCloseTo(0.35, 1))
  it('only looks at the last 3 weeks', () => expect(weeklyPace(days(60, (i) => (i < 39 ? 70 : 60)), addDays('2026-12-01', 59))).toBeCloseTo(0, 5))
  it('waits for enough weigh-ins over enough time', () => {
    expect(weeklyPace(days(6, () => 60), '2026-12-06')).toBeUndefined()
    expect(weeklyPace(days(10, () => 60), '2026-12-10')).toBeUndefined()
  })
})

describe('weightProblem', () => {
  it('accepts normal weights', () => expect(weightProblem(61.9, 61.2)).toBeUndefined())
  it('refuses the impossible', () => expect(weightProblem(619, 61.2)?.sure).toBe(true))
  it('asks about a likely typo', () => expect(weightProblem(69.1, 61.2)).toMatchObject({ sure: false }))
  it('has nothing to compare the first weigh-in with', () => expect(weightProblem(90)).toBeUndefined())
})
