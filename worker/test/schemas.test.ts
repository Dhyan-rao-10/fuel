import { expect, it } from 'vitest'
import { labelSchema } from '../src/ai/schemas'

it('keeps nutrients a label does not list as unknown, not zero', () => {
  const label = labelSchema.parse({ name: 'Muesli', servingGrams: null, per100: { kcal: 412, protein: '21.5', carbs: 48, fat: 15, calcium: null, sugar: 0 } })
  expect(label).toMatchObject({ servingGrams: null, per100: { protein: 21.5, calcium: null, sugar: 0 } })
})
