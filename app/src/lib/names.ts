// How foods read on screen. The database name stays in your log untouched; only what's shown is short.
import type { Food, FoodSource } from '../db/db'
import { describeAmount, type Amount } from './actions'

export interface ShownName {
  /** "Boiled egg" */
  name: string
  /** What the short name leaves out ("long-grain"), to tell similar foods apart. */
  detail?: string
}

/** Everyday foods whose database name can't be shortened by rule. */
const KNOWN: Record<string, string> = {
  'egg, whole, cooked, hard-boiled': 'Boiled egg',
  'egg, whole, cooked, fried': 'Fried egg',
  'egg, whole, cooked, poached': 'Poached egg',
  'egg, whole, cooked, scrambled': 'Scrambled egg',
  'egg, whole, cooked, omelet': 'Omelette',
  'egg, whole, raw, fresh': 'Egg, raw',
  'egg, white, raw, fresh': 'Egg white',
  'egg, yolk, raw, fresh': 'Egg yolk',
  'bananas, raw': 'Banana',
  'apples, raw, with skin': 'Apple',
  'milk, whole, 3.25% milkfat, with added vitamin d': 'Whole milk',
  'beverages, protein powder whey based': 'Whey protein powder',
  'butter oil, anhydrous': 'Ghee',
  'sauce, hot chile, sriracha': 'Sriracha',
  'peanut butter, smooth style, with salt': 'Peanut butter',
  'peanut butter, smooth style, without salt': 'Peanut butter, unsalted',
}

/** Words that say nothing you need when picking a food. */
const NOISE = /^(fresh|nfs|ns as to.*|all (commercial )?varieties|commercially prepared.*|commercial|regular|plain|mature seeds?|year round average|includes .*|with(out)? added .*|with(out)? salt( added)?|smooth style|unenriched|enriched|unprepared|usda commodity.*|not fortified|fluid|\d+(\.\d+)?% milkfat)$/i
/** Adjectives that read better in front: "Rice, brown" is "Brown rice". */
const IN_FRONT = /^(brown|white|red|green|black|yellow|wild|whole[- ]wheat|whole[- ]grain|wheat|sweet|greek|skim|lowfat|low fat|nonfat|reduced fat|dried|dark|cottage|cheddar|mozzarella|parmesan|feta|cream|basmati)$/i
/** Raw and cooked weigh very differently here, so "raw" always stays in the name. */
const RAW_MATTERS = /grain|pasta|legume|poultry|beef|pork|lamb|fish|sausage/i

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export function shownName(food: Pick<Food, 'name' | 'source' | 'category'>): ShownName {
  const full = food.name.trim()
  const known = KNOWN[full.toLowerCase()]
  if (known) return { name: known }
  switch (food.source) {
    case 'usda': return shortUsda(full, food.category ?? '')
    // "Lemon rice (Pulihora, Chitranna)", "Vegetable pulao (home-style)"
    case 'indb':
    case 'home': {
      const m = /^(.*?)\s*\((.*)\)\s*$/.exec(full)
      return m?.[1] ? { name: m[1], detail: /^home-style$/i.test(m[2]) ? undefined : m[2] } : { name: full }
    }
    // "Protein Chocolate (1 serving (36g))": the amount is shown next to it anyway.
    case 'off':
    case 'label': return { name: full.replace(/\s*\((?:1\s+serving\b.*|\d+(?:\.\d+)?\s*(?:g|ml))\)+\s*$/i, '') || full }
    default: return { name: full }
  }
}

function shortUsda(full: string, category: string): ShownName {
  const parts = full.split(/,\s*/)
  if (parts.length === 1) return { name: full }
  const [first, ...rest] = parts
  const front: string[] = []
  const after: string[] = []
  const detail: string[] = []
  for (const p of rest) {
    if (NOISE.test(p)) continue
    if (IN_FRONT.test(p) && front.length < 2) front.push(p.toLowerCase())
    else if (/^(raw|dry|uncooked)$/i.test(p)) (RAW_MATTERS.test(category) ? after : detail).push(p)
    else if (/^cooked$/i.test(p)) detail.push(p)
    else if (!after.length && !front.length) after.push(p)
    else detail.push(p)
  }
  const base = front.length ? `${front.join(' ')} ${first.toLowerCase()}` : first
  return { name: capital([base, ...after].join(', ')), detail: detail.join(', ') || undefined }
}

export const shortName = (food: Pick<Food, 'name' | 'source' | 'category'>) => shownName(food).name

/** '1 medium (7" to 7-7/8" long)' reads as "1 medium". Weights and volumes in brackets stay. */
export const tidyPortion = (label: string) => label.replace(/\s*\([^()]*(?:"|\binch|\bdia\b|\blong\b)[^()]*\)/gi, '')

const EGG = /^egg, (whole|white|yolk)\b/i

/** "2 eggs", "3 whites", "1 medium": an amount the way you'd say it. */
export function shownAmount(food: Pick<Food, 'name'>, a: Amount): string {
  const egg = EGG.exec(food.name)
  if (egg && /^1 (small|medium|large|extra large|jumbo)$/i.test(a.portionLabel)) {
    const unit = egg[1].toLowerCase() === 'whole' ? 'egg' : egg[1].toLowerCase()
    return `${Math.round(a.qty * 100) / 100} ${unit}${a.qty === 1 ? '' : 's'}`
  }
  return describeAmount({ ...a, portionLabel: tidyPortion(a.portionLabel) })
}

/** "Eggs, paneer and brown rice" from a list of foods. */
export function listNames(names: string[]): string {
  const list = names.map((n, i) => (i ? n.charAt(0).toLowerCase() + n.slice(1) : n))
  return new Intl.ListFormat('en', { type: 'conjunction' }).format(list).replace(/, and /, ' and ')
}

/** Where a food's numbers come from, in plain words. */
export const SOURCE_NAME: Record<FoodSource, string> = {
  indb: 'Indian food database', usda: 'US food database', off: 'From the barcode', custom: 'Your food', label: 'From the label',
  recipe: 'Your recipe', ai: 'AI estimate', quick: 'Your numbers', web: 'Restaurant listing', home: 'Home-style recipe',
}
