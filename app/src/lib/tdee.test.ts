import { describe, expect, it } from 'vitest'
import { addDays, dayRange } from './dates'
import { computeTargets, initialTdee, KCAL_PER_KG, mifflinBmr, weeklyCheckin, type Profile } from './tdee'
import { computeTrend } from './trend'

const profile: Profile = {
  sex: 'male', birthYear: 2004, heightCm: 175, activity: 1.55,
  goal: 'gain', ratePctPerWeek: 0.25, proteinGPerKg: 2, fatPct: 25,
}

describe('mifflin / initial estimate', () => {
  it('matches the published formula', () => {
    expect(mifflinBmr('male', 70, 175, 22)).toBeCloseTo(10 * 70 + 6.25 * 175 - 5 * 22 + 5)
    expect(mifflinBmr('female', 60, 160, 30)).toBeCloseTo(600 + 1000 - 150 - 161)
  })
  it('applies the activity factor', () => {
    expect(initialTdee(profile, 70, 2026)).toBe(Math.round(mifflinBmr('male', 70, 175, 22) * 1.55))
  })
})

describe('targets', () => {
  it('adds a surplus for muscle gain and fills carbs last', () => {
    const t = computeTargets(profile, 2600, 70)
    // 0.25% of 70 kg = 0.175 kg/week -> 192.5 kcal/day surplus
    expect(t.kcal).toBe(2790)
    expect(t.protein).toBe(140)
    expect(t.fat).toBe(Math.round((2790 * 0.25) / 9))
    expect(4 * t.protein + 4 * t.carbs + 9 * t.fat).toBeGreaterThan(2780)
    expect(4 * t.protein + 4 * t.carbs + 9 * t.fat).toBeLessThan(2800)
  })
  it('maintenance has no surplus', () => {
    expect(computeTargets({ ...profile, goal: 'maintain' }, 2500, 70).kcal).toBe(2500)
  })
})

describe('trend', () => {
  it('smooths noise and interpolates gaps', () => {
    const t = computeTrend([
      { date: '2026-01-01', kg: 70 },
      { date: '2026-01-05', kg: 72 },
    ])
    expect(t).toHaveLength(5)
    expect(t[2].kg).toBeUndefined()
    expect(t[4].trend).toBeGreaterThan(70)
    expect(t[4].trend).toBeLessThan(71)
  })
})

/** Simulate a person with a true expenditure, eating a fixed amount, with daily scale noise. */
function simulate(trueTdee: number, eat: number, days: number, startKg = 70, seed = 1) {
  let s = seed
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5
  const start = '2026-01-01'
  const weights = []
  const intake = new Map<string, number>()
  let kg = startKg
  for (const d of dayRange(start, addDays(start, days - 1))) {
    kg += (eat - trueTdee) / KCAL_PER_KG
    weights.push({ date: d, kg: kg + rand() * 1.5 }) // ±0.75 kg water noise
    intake.set(d, eat + rand() * 300)
  }
  return { weights, intake, end: addDays(start, days - 1) }
}

describe('adaptive expenditure', () => {
  it('moves a wrong starting guess toward the true expenditure over weekly check-ins', () => {
    const trueTdee = 2900
    const { weights, intake } = simulate(trueTdee, 3100, 120)
    let tdee = 2400 // starting guess is 500 kcal too low
    for (let week = 4; week <= 17; week++) {
      const end = addDays('2026-01-01', week * 7 - 1)
      const trend = computeTrend(weights.filter((w) => w.date <= end), end)
      tdee = weeklyCheckin({ prevTdee: tdee, intake, trend, endDate: end }).tdee
    }
    expect(Math.abs(tdee - trueTdee)).toBeLessThan(200)
  })

  it('never moves more than 150 kcal in one check-in', () => {
    const { weights, intake, end } = simulate(3500, 2000, 28)
    const r = weeklyCheckin({ prevTdee: 2000, intake, trend: computeTrend(weights, end), endDate: end })
    expect(r.status).toBe('updated')
    expect(r.tdee - 2000).toBeLessThanOrEqual(150)
  })

  it('waits for at least 7 logged days', () => {
    const { weights, intake, end } = simulate(2600, 2600, 28)
    const sparse = new Map([...intake].slice(0, 5))
    const r = weeklyCheckin({ prevTdee: 2500, intake: sparse, trend: computeTrend(weights, end), endDate: end })
    expect(r.status).toBe('not-enough-data')
    expect(r.tdee).toBe(2500)
  })
})
