import { useState } from 'react'
import { Button, Field, Input, NumberInput, Segmented, Sheet } from '../../components/ui'
import { newId, save, type CustomFood, type FoodSource } from '../../db/db'
import { deleteWithUndo } from '../../lib/actions'
import type { NutrientKey, Nutrients } from '../../lib/nutrients'

const FIELDS: { key: NutrientKey; label: string; unit: string }[] = [
  { key: 'kcal', label: 'Calories', unit: 'kcal' },
  { key: 'protein', label: 'Protein', unit: 'g' },
  { key: 'carbs', label: 'Carbs', unit: 'g' },
  { key: 'fat', label: 'Fat', unit: 'g' },
  { key: 'fiber', label: 'Fibre', unit: 'g' },
  { key: 'sugar', label: 'Sugar', unit: 'g' },
  { key: 'satFat', label: 'Saturated fat', unit: 'g' },
  { key: 'sodium', label: 'Sodium', unit: 'mg' },
  { key: 'cholesterol', label: 'Cholesterol', unit: 'mg' },
  { key: 'calcium', label: 'Calcium', unit: 'mg' },
  { key: 'iron', label: 'Iron', unit: 'mg' },
]

export interface FoodDraft {
  name?: string
  brand?: string
  barcode?: string
  per100?: Nutrients
  servingGrams?: number
  servingLabel?: string
  source?: FoodSource
}

/** Create or edit your own food, e.g. from a nutrition label. Indian labels list values per 100 g. */
export function CustomFoodEditor({ existing, draft, onSaved, onClose, title }: {
  existing?: CustomFood
  draft?: FoodDraft
  onSaved: (f: CustomFood) => void
  onClose: () => void
  title?: string
}) {
  const init = existing ?? draft ?? {}
  const firstPortion = existing?.portions[0]
  const [name, setName] = useState(init.name ?? '')
  const [brand, setBrand] = useState(init.brand ?? '')
  const [barcode, setBarcode] = useState(init.barcode ?? '')
  const [basis, setBasis] = useState<'100g' | 'serving'>('100g')
  const [servingGrams, setServingGrams] = useState<number | undefined>(firstPortion?.grams ?? draft?.servingGrams)
  const [servingLabel, setServingLabel] = useState(firstPortion?.label ?? draft?.servingLabel ?? '1 serving')
  const [values, setValues] = useState<Nutrients>(init.per100 ?? {})

  const factor = basis === 'serving' && servingGrams ? 100 / servingGrams : 1
  const valid = name.trim() && values.kcal != null && (basis === '100g' || (servingGrams ?? 0) > 0)

  const submit = async () => {
    if (!valid) return
    const per100: Nutrients = {}
    for (const [k, v] of Object.entries(values) as [NutrientKey, number | undefined][]) {
      if (v != null) per100[k] = v * factor
    }
    const food: Omit<CustomFood, 'updatedAt'> = {
      id: existing?.id ?? `custom:${newId()}`,
      name: name.trim(),
      brand: brand.trim() || undefined,
      barcode: barcode.trim() || undefined,
      source: existing?.source ?? draft?.source ?? 'custom',
      per100,
      portions: servingGrams ? [{ label: servingLabel.trim() || '1 serving', grams: servingGrams }] : [],
    }
    onSaved(await save<CustomFood>('foods', food))
  }

  return (
    <Sheet
      title={title ?? (existing ? 'Edit food' : 'New food')}
      onClose={onClose}
      footer={
        <div className="flex gap-2">
          {existing && <Button variant="danger" onClick={async () => { await deleteWithUndo('foods', existing.id, existing.name); onClose() }}>Delete</Button>}
          <Button className="flex-1" disabled={!valid} onClick={() => submit()}>Save</Button>
        </div>
      }
    >
      <div className="space-y-4 px-4 pt-1 pb-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Masti Dahi" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Brand (optional)"><Input value={brand} onChange={(e) => setBrand(e.target.value)} /></Field>
          <Field label="Barcode (optional)"><Input inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Serving size (g)"><NumberInput value={servingGrams} onChange={setServingGrams} placeholder="30" /></Field>
          <Field label="Serving name"><Input value={servingLabel} onChange={(e) => setServingLabel(e.target.value)} /></Field>
        </div>
        <Field label="The numbers are">
          <Segmented value={basis} onChange={setBasis} options={[{ value: '100g', label: 'Per 100 g' }, { value: 'serving', label: 'Per serving' }]} />
        </Field>
        <div className="divide-y divide-line rounded-2xl bg-surface px-4">
          {FIELDS.map((f) => (
            <label key={f.key} className="flex min-h-14 items-center gap-3 py-1">
              <span className="flex-1">{f.label}{f.key === 'kcal' && <span className="text-sm text-muted"> (needed)</span>}</span>
              <NumberInput
                className="w-24 text-right"
                value={values[f.key] != null ? Math.round(values[f.key]! * 100) / 100 : undefined}
                onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))}
              />
              <span className="w-9 text-sm text-muted">{f.unit}</span>
            </label>
          ))}
        </div>
      </div>
    </Sheet>
  )
}
