import type { Food } from '../db/db'
import type { AiItem, DishLookup } from './api'

type Listing = Extract<DishLookup, { found: true }>
type Estimate = Pick<AiItem, 'grams' | 'kcal' | 'protein' | 'carbs' | 'fat'>

const MACROS = ['protein', 'carbs', 'fat'] as const

/** Which of protein, carbs and fat the listing leaves out. */
export const unlisted = (l: Listing) => MACROS.filter((k) => l[k] == null)

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/**
 * A restaurant dish's listed nutrition as a food. Listings give one serving; when they don't say
 * what it weighs, the AI's portion estimate stands in, so the serving's nutrition stays exact.
 * Protein, carbs or fat that aren't listed come from the AI's estimate, scaled to the listed calories.
 * Food eaten by the slice or piece also gets a per-piece portion.
 */
export function listedFood(l: Listing, ai: Estimate): Food {
  const grams = l.servingGrams && l.servingGrams > 0 ? l.servingGrams : ai.grams > 0 ? ai.grams : 100
  const f = 100 / grams
  const macro = (k: (typeof MACROS)[number]) => l[k] ?? (ai.kcal > 0 ? (ai[k] * l.kcal) / ai.kcal : 0)
  const size = l.size && !l.name.toLowerCase().includes(l.size.toLowerCase()) ? ` (${l.size})` : ''
  const name = `${l.name}${size}`
  return {
    id: `web:${slug(`${l.brand} ${name}`)}`,
    name,
    brand: l.brand,
    source: 'web',
    per100: {
      kcal: l.kcal * f, protein: macro('protein') * f, carbs: macro('carbs') * f, fat: macro('fat') * f,
      ...(l.fiber != null ? { fiber: l.fiber * f } : {}),
    },
    portions: [
      { label: `1 ${l.size ? l.size.toLowerCase() : 'serving'}`, grams: Math.round(grams) },
      // "2 slices" of a listed medium pizza: a share of the serving.
      ...(l.pieces && l.pieces > 1 ? [{ label: `1 ${/pizza/i.test(name) ? 'slice' : 'piece'}`, grams: Math.round(grams / l.pieces) }] : []),
    ],
  }
}
