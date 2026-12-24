import { z } from 'zod'

const num = z.coerce.number().finite().nonnegative()
// null first: otherwise the number coercion turns "not listed" into 0.
const optNum = z.union([z.null(), num]).optional()

const itemSchema = z.object({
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
  /** The user stated this item's calories themselves. */
  given: z.unknown().optional().transform((v) => v === true || v === 'true'),
})

export const mealSchema = z.object({
  items: z.array(itemSchema),
  notes: z.string().optional(),
})

/** Meal ideas. Each one's items have the same shape as a meal, so the app can log them the same way. */
export const suggestSchema = z.object({
  reply: z.string(),
  ideas: z.array(z.object({
    title: z.string().min(1),
    why: z.string().nullable().optional(),
    items: z.array(itemSchema).min(1),
  })).max(6),
})

export const suggestRequestSchema = z.object({
  question: z.string().trim().min(1).max(500),
  /** Today's log, targets and usual foods, written out by the app. */
  context: z.string().max(8000),
  /** Earlier questions in this conversation with what was suggested, oldest first. */
  previous: z.array(z.object({ question: z.string().max(500), answer: z.string().max(1500) })).max(4).optional(),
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
