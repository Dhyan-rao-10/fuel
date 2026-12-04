import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { describeAmount } from './actions'

describe('describeAmount', () => {
  it('reads naturally', () => {
    expect(describeAmount({ qty: 2, portionLabel: '1 chapati', grams: 72 })).toBe('2 chapati')
    expect(describeAmount({ qty: 1, portionLabel: '1 bowl', grams: 278 })).toBe('1 bowl')
    expect(describeAmount({ qty: 1.5, portionLabel: '1 serving (38 g)', grams: 57 })).toBe('1.5 serving (38 g)')
    expect(describeAmount({ qty: 2, portionLabel: 'Whole pack (500 g)', grams: 1000 })).toBe('2 × Whole pack (500 g)')
    expect(describeAmount({ qty: 150, portionLabel: 'g', grams: 150 })).toBe('150 g')
    expect(describeAmount({ qty: 1, portionLabel: '2 rotis (80 g)', grams: 80 })).toBe('2 rotis (80 g)')
  })
})
