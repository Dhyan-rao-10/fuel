import { describe, expect, it } from 'vitest'
import { onDay, weighInStreak } from './dates'

describe('weighInStreak', () => {
  const days = new Set(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05'])
  it('counts back from the day itself', () => expect(weighInStreak(days, '2026-12-03')).toBe(3))
  it('keeps yesterday\'s streak while today is not logged yet', () => expect(weighInStreak(days, '2026-12-04')).toBe(3))
  it('breaks on a gap', () => expect(weighInStreak(days, '2026-12-05')).toBe(1))
  it('is zero with nothing recent', () => expect(weighInStreak(days, '2026-12-08')).toBe(0))
})

it('names a day at the end of a sentence', () => {
  expect(onDay('2026-12-26', '2026-12-26')).toBe('today')
  expect(onDay('2026-12-25', '2026-12-26')).toBe('yesterday')
  expect(onDay('2026-12-22', '2026-12-26')).toMatch(/^on Tue/)
})
