import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { alive, db, restoreDeleted, type Food } from '../db/db'
import { deleteWithUndo, describeAmount, logFood } from './actions'
import { currentToast } from './toast'

describe('describeAmount', () => {
  it('reads naturally', () => {
    expect(describeAmount({ qty: 2, portionLabel: '1 chapati', grams: 72 })).toBe('2 chapati')
    expect(describeAmount({ qty: 2, portionLabel: '1 cup', grams: 300 })).toBe('2 cups')
    expect(describeAmount({ qty: 2, portionLabel: '1 large', grams: 100 })).toBe('2 large')
    expect(describeAmount({ qty: 1, portionLabel: '1 bowl', grams: 278 })).toBe('1 bowl')
    expect(describeAmount({ qty: 1.5, portionLabel: '1 serving (38 g)', grams: 57 })).toBe('1.5 servings (38 g)')
    expect(describeAmount({ qty: 2, portionLabel: 'Whole pack (500 g)', grams: 1000 })).toBe('2 × Whole pack (500 g)')
    expect(describeAmount({ qty: 150, portionLabel: 'g', grams: 150 })).toBe('150 g')
    expect(describeAmount({ qty: 1, portionLabel: '2 rotis (80 g)', grams: 80 })).toBe('2 rotis (80 g)')
  })
})

describe('deleting', () => {
  const egg: Food = { id: 'usda:egg', name: 'Egg', source: 'usda', per100: { kcal: 155 }, portions: [] }

  it('can be undone, and the restored entry counts as a new change to back up', async () => {
    const e = await logFood('2026-12-24', 'breakfast', egg, { grams: 50, qty: 1, portionLabel: '1 large' })
    await deleteWithUndo('entries', e.id, 'Egg')
    const gone = await db.entries.get(e.id)
    expect(alive(gone)).toBe(false)
    expect(currentToast()?.action?.label).toBe('Undo')
    await restoreDeleted('entries', [e.id])
    const back = await db.entries.get(e.id)
    expect(alive(back)).toBe(true)
    expect(back!.updatedAt).toBeGreaterThanOrEqual(gone!.updatedAt)
    expect(back!.grams).toBe(50)
  })
})
