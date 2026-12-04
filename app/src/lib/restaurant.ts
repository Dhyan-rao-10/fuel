import type { Food } from '../db/db'
import type { DishLookup } from './api'

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/**
 * A restaurant dish's listed nutrition as a food. Listings give one serving; when they don't say
 * what it weighs, the AI's portion estimate stands in, so the serving's nutrition stays exact.
 * Food eaten by the slice or piece also gets a per-piece portion.
 */
export function listedFood(l: Extract<DishLookup, { found: true }>, fallbackGrams: number): Food {
  const grams = l.servingGrams && l.servingGrams > 0 ? l.servingGrams : fallbackGrams > 0 ? fallbackGrams : 100
  const f = 100 / grams
  const size = l.size && !l.name.toLowerCase().includes(l.size.toLowerCase()) ? ` (${l.size})` : ''
  const name = `${l.name}${size}`
  return {
    id: `web:${slug(`${l.brand} ${name}`)}`,
    name,
    brand: l.brand,
    source: 'web',
    per100: {
      kcal: l.kcal * f, protein: l.protein * f, carbs: l.carbs * f, fat: l.fat * f,
      ...(l.fiber != null ? { fiber: l.fiber * f } : {}),
    },
    portions: [
      { label: `1 ${l.size ? l.size.toLowerCase() : 'serving'}`, grams: Math.round(grams) },
      // "2 slices" of a listed medium pizza: a share of the serving.
      ...(l.pieces && l.pieces > 1 ? [{ label: `1 ${/pizza/i.test(name) ? 'slice' : 'piece'}`, grams: Math.round(grams / l.pieces) }] : []),
    ],
  }
}
