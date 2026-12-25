import { useState } from 'react'
import { Button, Field, Input, NumberInput, Sheet } from '../../components/ui'
import { newId, type Food } from '../../db/db'

/** For when you already know the numbers, like a menu that lists calories. */
export function QuickAdd({ onAdd, onClose }: { onAdd: (f: Food) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState('')
  const [kcal, setKcal] = useState<number>()
  const [protein, setProtein] = useState<number>()
  const [carbs, setCarbs] = useState<number>()
  const [fat, setFat] = useState<number>()
  const submit = async () => {
    if (!kcal) return
    await onAdd({
      id: `quick:${newId()}`, name: name.trim() || 'Quick add', source: 'quick', portions: [],
      // stored as "per 100 g" with a 100 g entry, so the numbers are the totals
      per100: { kcal, ...(protein != null && { protein }), ...(carbs != null && { carbs }), ...(fat != null && { fat }) },
    })
  }
  return (
    <Sheet title="Enter calories" size="auto" onClose={onClose} footer={<Button className="w-full" disabled={!kcal} onClick={submit}>Add</Button>}>
      <div className="space-y-4 px-4 pt-1 pb-2">
        <Field label="Calories (kcal)"><NumberInput autoFocus value={kcal} onChange={setKcal} /></Field>
        <Field label="Name (optional)"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Canteen thali" /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Protein (g)"><NumberInput value={protein} onChange={setProtein} /></Field>
          <Field label="Carbs (g)"><NumberInput value={carbs} onChange={setCarbs} /></Field>
          <Field label="Fat (g)"><NumberInput value={fat} onChange={setFat} /></Field>
        </div>
      </div>
    </Sheet>
  )
}
