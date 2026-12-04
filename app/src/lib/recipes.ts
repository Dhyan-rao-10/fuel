import type { Food, Recipe } from '../db/db'
import { scale, sumNutrients, NUTRIENT_KEYS, type Nutrients } from './nutrients'

export interface RecipeNutrition {
  rawGrams: number
  cookedGrams: number
  total: Nutrients
  per100: Nutrients
  perServing: Nutrients
  servingGrams: number
}

/**
 * Recipe maths: sum the ingredients, then spread over the cooked weight. Cooking changes weight
 * (water lost or absorbed) but not calories, so per-100 g values use the cooked weight when known.
 */
export function recipeNutrition(r: Pick<Recipe, 'ingredients' | 'cookedGrams' | 'servings'>): RecipeNutrition {
  const rawGrams = r.ingredients.reduce((s, i) => s + i.grams, 0)
  const cookedGrams = r.cookedGrams && r.cookedGrams > 0 ? r.cookedGrams : rawGrams
  const totals = sumNutrients(r.ingredients.map((i) => scale(i.food.per100, i.grams)))
  const total: Nutrients = {}
  for (const k of NUTRIENT_KEYS) {
    // Only report a nutrient if every ingredient had it; otherwise it would silently undercount.
    if (totals.missing[k] === 0) total[k] = totals.values[k]
  }
  const per100 = cookedGrams > 0 ? scale(total, 10000 / cookedGrams) : {}
  const servings = Math.max(1, r.servings || 1)
  const servingGrams = cookedGrams / servings
  return { rawGrams, cookedGrams, total, per100, perServing: scale(per100, servingGrams), servingGrams }
}

export function recipeToFood(r: Recipe): Food {
  const n = recipeNutrition(r)
  return {
    id: r.id,
    name: r.name,
    source: 'recipe',
    per100: n.per100,
    portions: [
      { label: '1 serving', grams: Math.round(n.servingGrams) },
      ...(r.servings > 1 ? [{ label: 'Whole recipe', grams: Math.round(n.cookedGrams) }] : []),
    ],
  }
}
