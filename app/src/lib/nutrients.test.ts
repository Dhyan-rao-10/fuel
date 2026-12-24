import { describe, expect, it } from 'vitest'
import { averageDay, sumNutrients } from './nutrients'

describe('averageDay', () => {
  it('averages the totals and keeps count of foods with no data', () => {
    const avg = averageDay([sumNutrients([{ kcal: 100, iron: 4 }, { kcal: 100 }]), sumNutrients([{ kcal: 400, iron: 2 }])])
    expect(avg.values.kcal).toBe(300)
    expect(avg.values.iron).toBe(3)
    expect(avg.missing.iron).toBe(1)
    expect(avg.count).toBe(3)
  })
  it('is zero with no days', () => expect(averageDay([]).values.kcal).toBe(0))
})
