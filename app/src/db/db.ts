import Dexie, { type EntityTable } from 'dexie'
import type { Nutrients } from '../lib/nutrients'
import type { Profile, Targets } from '../lib/tdee'

export type Meal = 'breakfast' | 'lunch' | 'snacks' | 'dinner'
export const MEALS: { id: Meal; label: string }[] = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'snacks', label: 'Snacks' },
  { id: 'dinner', label: 'Dinner' },
]

/** `web`: a restaurant or brand dish's listed nutrition, found online. `home`: a home-style dish built from standard ingredients. */
export type FoodSource = 'indb' | 'usda' | 'off' | 'custom' | 'label' | 'recipe' | 'ai' | 'quick' | 'web' | 'home'

export interface Portion {
  label: string
  grams: number
}

/** Everything needed to log a food. Copied into each log entry so history never changes. */
export interface Food {
  id: string
  name: string
  brand?: string
  source: FoodSource
  per100: Nutrients
  portions: Portion[]
  barcode?: string
  category?: string
}

/** Every synced row carries these. Deletes are soft so they can sync. */
export interface Synced {
  id: string
  updatedAt: number
  deleted?: 0 | 1
}

export interface LogEntry extends Synced {
  date: string
  meal: Meal
  food: Food
  grams: number
  portionLabel: string
  qty: number
  aiEstimate?: boolean
  createdAt: number
}

export type CustomFood = Synced & Food

export interface RecipeIngredient {
  food: Food
  grams: number
  label: string
}

export interface Recipe extends Synced {
  name: string
  ingredients: RecipeIngredient[]
  /** Weight of the finished dish; if unknown the raw ingredient weight is used. */
  cookedGrams?: number
  servings: number
}

export interface SavedMealItem {
  food: Food
  grams: number
  portionLabel: string
  qty: number
}

export interface SavedMeal extends Synced {
  name: string
  items: SavedMealItem[]
}

export interface Favorite extends Synced {
  food: Food
}

/** id = date */
export interface WeightEntry extends Synced {
  kg: number
}

/** id = date. Days flagged incomplete are left out of the expenditure estimate. */
export interface DayStatus extends Synced {
  incomplete: boolean
}

export interface Checkin extends Synced {
  date: string
  tdee: number
  observed?: number
  loggedDays: number
  trendKg?: number
  targets: Targets
}

export interface Setting extends Synced {
  value: unknown
}

export interface BarcodeCacheRow {
  barcode: string
  food: Food | null
  fetchedAt: number
}

class FuelDB extends Dexie {
  entries!: EntityTable<LogEntry, 'id'>
  foods!: EntityTable<CustomFood, 'id'>
  recipes!: EntityTable<Recipe, 'id'>
  meals!: EntityTable<SavedMeal, 'id'>
  favorites!: EntityTable<Favorite, 'id'>
  weights!: EntityTable<WeightEntry, 'id'>
  days!: EntityTable<DayStatus, 'id'>
  checkins!: EntityTable<Checkin, 'id'>
  settings!: EntityTable<Setting, 'id'>
  barcodeCache!: EntityTable<BarcodeCacheRow, 'barcode'>

  constructor() {
    super('fuel')
    this.version(1).stores({
      entries: 'id, date, updatedAt',
      foods: 'id, barcode, updatedAt',
      recipes: 'id, updatedAt',
      meals: 'id, updatedAt',
      favorites: 'id, updatedAt',
      weights: 'id, updatedAt',
      days: 'id, updatedAt',
      checkins: 'id, date, updatedAt',
      settings: 'id, updatedAt',
      barcodeCache: 'barcode',
    })
  }
}

export const db = new FuelDB()

export const SYNCED_TABLES = [
  'entries', 'foods', 'recipes', 'meals', 'favorites', 'weights', 'days', 'checkins', 'settings',
] as const
export type SyncedTable = (typeof SYNCED_TABLES)[number]

/** Settings whose id starts with this prefix stay on this device (e.g. the server token). */
export const LOCAL_SETTING_PREFIX = 'local.'

export function newId(): string {
  return crypto.randomUUID()
}

type Listener = () => void
const writeListeners = new Set<Listener>()
export function onLocalWrite(fn: Listener): () => void {
  writeListeners.add(fn)
  return () => { writeListeners.delete(fn) }
}
function notify() {
  writeListeners.forEach((fn) => fn())
}

/** Insert or update a synced row, stamping updatedAt. */
export async function save<T extends Synced>(table: SyncedTable, row: Omit<T, 'updatedAt'> & { updatedAt?: number }) {
  const stamped = { ...row, updatedAt: Date.now() } as T
  await (db[table] as unknown as EntityTable<T, 'id'>).put(stamped)
  notify()
  return stamped
}

export async function saveMany<T extends Synced>(table: SyncedTable, rows: (Omit<T, 'updatedAt'> & { updatedAt?: number })[]) {
  const now = Date.now()
  await (db[table] as unknown as EntityTable<T, 'id'>).bulkPut(rows.map((r) => ({ ...r, updatedAt: now }) as T))
  notify()
}

export async function softDelete(table: SyncedTable, id: string) {
  const t = db[table] as unknown as EntityTable<Synced, 'id'>
  const row = await t.get(id)
  if (row) {
    await t.put({ ...row, deleted: 1, updatedAt: Date.now() })
    notify()
  }
}

/** Brings back rows deleted with softDelete (they keep their data until then). */
export async function restoreDeleted(table: SyncedTable, ids: string[]) {
  const t = db[table] as unknown as EntityTable<Synced, 'id'>
  const rows = (await t.bulkGet(ids)).filter((r): r is Synced => !!r?.deleted)
  const now = Date.now()
  await t.bulkPut(rows.map((r) => ({ ...r, deleted: undefined, updatedAt: now })))
  notify()
}

export const alive = <T extends Synced>(r: T | undefined): r is T => !!r && !r.deleted

// ---------- settings ----------

export const SETTING = {
  profile: 'profile',
  /** Current expenditure estimate (kcal/day). */
  tdee: 'tdee',
  /** Manual override of targets; null = adaptive. */
  manualTargets: 'manualTargets',
  /** How Ask AI shows amounts: 'g' (default) or 'serving'. */
  amountUnit: 'amountUnit',
  /** Scan barcodes from a photo, so iPhone doesn't ask to use the live camera. Kept on this phone. */
  photoScan: 'local.photoScan',
  server: 'local.server',
  syncState: 'local.sync',
} as const

export async function getSetting<T>(id: string): Promise<T | undefined> {
  const r = await db.settings.get(id)
  return r && !r.deleted ? (r.value as T) : undefined
}

export async function setSetting(id: string, value: unknown) {
  if (id.startsWith(LOCAL_SETTING_PREFIX)) {
    await db.settings.put({ id, value, updatedAt: Date.now() })
    return
  }
  await save<Setting>('settings', { id, value })
}

export type { Profile, Targets }
