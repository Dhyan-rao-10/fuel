// Order must match NUTRIENTS in scripts/build-foods.mjs (foods.json stores values positionally).
export const NUTRIENT_KEYS = [
  'kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'satFat', 'cholesterol',
  'sodium', 'potassium', 'calcium', 'iron', 'magnesium', 'zinc', 'phosphorus',
  'vitA', 'vitC', 'vitD', 'vitE', 'vitK', 'vitB1', 'vitB2', 'vitB3', 'vitB6', 'vitB12', 'folate',
] as const

export type NutrientKey = (typeof NUTRIENT_KEYS)[number]
/** Missing key = value unknown for that food (not zero). */
export type Nutrients = Partial<Record<NutrientKey, number>>

export const MACROS = ['kcal', 'protein', 'carbs', 'fat'] as const
export const MICROS = NUTRIENT_KEYS.filter((k) => !(MACROS as readonly string[]).includes(k))

interface Info {
  label: string
  unit: string
  /** Approximate daily targets for adults, after ICMR-NIN 2020 RDAs. */
  rda?: { male: number; female: number }
  /** For things to keep under rather than reach. */
  limit?: number
}

export const NUTRIENT_INFO: Record<NutrientKey, Info> = {
  kcal: { label: 'Calories', unit: 'kcal' },
  protein: { label: 'Protein', unit: 'g' },
  carbs: { label: 'Carbs', unit: 'g' },
  fat: { label: 'Fat', unit: 'g' },
  fiber: { label: 'Fibre', unit: 'g', rda: { male: 30, female: 25 } },
  sugar: { label: 'Sugar', unit: 'g', limit: 50 },
  satFat: { label: 'Saturated fat', unit: 'g', limit: 22 },
  cholesterol: { label: 'Cholesterol', unit: 'mg', limit: 300 },
  sodium: { label: 'Sodium', unit: 'mg', limit: 2000 },
  potassium: { label: 'Potassium', unit: 'mg', rda: { male: 3510, female: 3510 } },
  calcium: { label: 'Calcium', unit: 'mg', rda: { male: 1000, female: 1000 } },
  iron: { label: 'Iron', unit: 'mg', rda: { male: 19, female: 29 } },
  magnesium: { label: 'Magnesium', unit: 'mg', rda: { male: 440, female: 370 } },
  zinc: { label: 'Zinc', unit: 'mg', rda: { male: 17, female: 13.2 } },
  phosphorus: { label: 'Phosphorus', unit: 'mg', rda: { male: 1000, female: 1000 } },
  vitA: { label: 'Vitamin A', unit: 'µg', rda: { male: 1000, female: 840 } },
  vitC: { label: 'Vitamin C', unit: 'mg', rda: { male: 80, female: 65 } },
  vitD: { label: 'Vitamin D', unit: 'µg', rda: { male: 15, female: 15 } },
  vitE: { label: 'Vitamin E', unit: 'mg', rda: { male: 10, female: 10 } },
  vitK: { label: 'Vitamin K', unit: 'µg', rda: { male: 55, female: 55 } },
  vitB1: { label: 'Thiamine (B1)', unit: 'mg', rda: { male: 1.4, female: 1.4 } },
  vitB2: { label: 'Riboflavin (B2)', unit: 'mg', rda: { male: 2.0, female: 1.9 } },
  vitB3: { label: 'Niacin (B3)', unit: 'mg', rda: { male: 14, female: 11 } },
  vitB6: { label: 'Vitamin B6', unit: 'mg', rda: { male: 1.9, female: 1.9 } },
  vitB12: { label: 'Vitamin B12', unit: 'µg', rda: { male: 2.5, female: 2.5 } },
  folate: { label: 'Folate', unit: 'µg', rda: { male: 300, female: 220 } },
}

/** Nutrients for `grams` of a food given its per-100 g values. */
export function scale(per100: Nutrients, grams: number): Nutrients {
  const out: Nutrients = {}
  const f = grams / 100
  for (const k of NUTRIENT_KEYS) {
    const v = per100[k]
    if (v != null) out[k] = v * f
  }
  return out
}

export interface Totals {
  values: Record<NutrientKey, number>
  /** How many items had no value for this nutrient (so the total is a lower bound). */
  missing: Record<NutrientKey, number>
  count: number
}

export function sumNutrients(items: Nutrients[]): Totals {
  const values = Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, 0])) as Record<NutrientKey, number>
  const missing = Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, 0])) as Record<NutrientKey, number>
  for (const n of items) {
    for (const k of NUTRIENT_KEYS) {
      const v = n[k]
      if (v == null) missing[k]++
      else values[k] += v
    }
  }
  return { values, missing, count: items.length }
}

/** A typical day out of several days' totals. `missing` and `count` stay totals: how many of all the foods had no data. */
export function averageDay(days: Totals[]): Totals {
  const each = (pick: (t: Totals, k: NutrientKey) => number, f: number) =>
    Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, days.reduce((s, t) => s + pick(t, k), 0) * f])) as Record<NutrientKey, number>
  return {
    values: each((t, k) => t.values[k], days.length ? 1 / days.length : 0),
    missing: each((t, k) => t.missing[k], 1),
    count: days.reduce((s, t) => s + t.count, 0),
  }
}

export function fmt(n: number | undefined | null, digits = 0): string {
  if (n == null || Number.isNaN(n)) return '–'
  if (digits === 0) return Math.round(n).toLocaleString('en-IN')
  return n.toLocaleString('en-IN', { maximumFractionDigits: digits, minimumFractionDigits: 0 })
}

/** Smart rounding for micronutrient display. */
export function fmtAuto(n: number | undefined | null): string {
  if (n == null || Number.isNaN(n)) return '–'
  const a = Math.abs(n)
  return fmt(n, a >= 100 ? 0 : a >= 10 ? 1 : 2)
}
