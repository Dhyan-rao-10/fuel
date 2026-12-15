import { z } from 'zod'

const num = z.coerce.number().finite().nonnegative()
// null first: otherwise the number coercion turns "not listed" into 0.
const optNum = z.union([z.null(), num]).optional()

export const mealSchema = z.object({
  items: z.array(z.object({
    name: z.string().min(1),
    /** Restaurant or brand the user named; the app looks these up on the web. */
    brand: z.string().nullable().optional(),
    search: z.string().optional(),
    qty: num.optional(),
    unit: z.string().optional(),
    grams: num,
    kcal: num,
    protein: num.optional(),
    carbs: num.optional(),
    fat: num.optional(),
    fiber: optNum,
    confidence: z.coerce.number().min(0).max(1).optional(),
  })),
  notes: z.string().optional(),
})

export const labelSchema = z.union([
  z.object({ error: z.string() }),
  z.object({
    name: z.string().nullable().optional(),
    brand: z.string().nullable().optional(),
    servingGrams: optNum,
    per100: z.object({
      kcal: num, protein: optNum, carbs: optNum, fat: optNum, fiber: optNum, sugar: optNum, satFat: optNum,
      cholesterol: optNum, sodium: optNum, calcium: optNum, iron: optNum, potassium: optNum,
    }),
  }),
])

export const imageSchema = z.object({
  mime: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  // ~4 MB of base64 is plenty for a 1600 px JPEG
  data: z.string().min(100).max(4_000_000),
})
