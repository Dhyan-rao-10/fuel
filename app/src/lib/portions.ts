import type { Food, Portion } from '../db/db'

const UNIT_SYNONYMS: Record<string, string> = {
  tablespoon: 'tbsp', tablespoons: 'tbsp', tbsps: 'tbsp', teaspoon: 'tsp', teaspoons: 'tsp', tsps: 'tsp',
  scoops: 'scoop', glasses: 'glass', cups: 'cup', pieces: 'piece', slices: 'slice', cubes: 'cube',
}
const word = (w: string) => UNIT_SYNONYMS[w] ?? w
const words = (s: string) => s.toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-z]+/).filter(Boolean).map(word)

/**
 * Grams for "2 large" or "1 scoop" using the food's own portion sizes, or undefined when none
 * fits. The AI guesses a weight for a scoop; the label knows it.
 */
export function labelledGrams(food: Food, qty: number, unit: string): number | undefined {
  if (!(qty > 0)) return undefined
  const unitWords = new Set(words(unit))
  if (unitWords.has('g') || unitWords.has('ml') || unitWords.has('gram') || unitWords.has('grams')) return undefined
  const portion = food.portions.find((p) => {
    const first = words(p.label.replace(/^[\d.\s/]+/, ''))[0]
    return first && unitWords.has(first) && /^1\b/.test(p.label)
  })
  return portion ? Math.round(qty * portion.grams) : undefined
}

/** An "ml" unit for drinks, priced from a portion whose label gives its volume ("1 glass (250 ml)"). */
export function mlUnit(portions: Portion[]): Portion | undefined {
  for (const p of portions) {
    const m = /(\d+(?:\.\d+)?)\s*ml\b/i.exec(p.label)
    if (m && Number(m[1]) > 0) return { label: 'ml', grams: p.grams / Number(m[1]) }
  }
  return undefined
}
