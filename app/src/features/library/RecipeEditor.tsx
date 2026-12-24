import { useState } from 'react'
import { IconPlus } from '../../components/icons'
import { Button, Card, Field, Input, NumberInput, Sheet } from '../../components/ui'
import { newId, save, type Food, type Recipe, type RecipeIngredient } from '../../db/db'
import { deleteWithUndo, describeAmount, snapshot } from '../../lib/actions'
import { fmt, scale } from '../../lib/nutrients'
import { recipeNutrition } from '../../lib/recipes'
import { SearchPanel } from '../add/SearchPanel'
import { FoodDetail } from '../food/FoodDetail'

/**
 * Enter a home recipe once (e.g. dal: 200 g toor dal, 1 tbsp ghee, onion, tomato...), weigh the
 * finished pot if you can, and log bowls of it later.
 */
export function RecipeEditor({ existing, onClose }: { existing?: Recipe; onClose: () => void }) {
  const [name, setName] = useState(existing?.name ?? '')
  const [servings, setServings] = useState<number | undefined>(existing?.servings ?? 4)
  const [cookedGrams, setCookedGrams] = useState<number | undefined>(existing?.cookedGrams)
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>(existing?.ingredients ?? [])
  const [picking, setPicking] = useState(false)
  const [amountFor, setAmountFor] = useState<{ food: Food; index?: number } | null>(null)

  const n = recipeNutrition({ ingredients, cookedGrams, servings: servings ?? 1 })
  const valid = name.trim() && ingredients.length > 0

  const submit = async () => {
    if (!valid) return
    await save<Recipe>('recipes', {
      id: existing?.id ?? `recipe:${newId()}`, name: name.trim(), ingredients,
      cookedGrams: cookedGrams || undefined, servings: Math.max(1, servings ?? 1),
    })
    onClose()
  }

  if (amountFor) {
    const current = amountFor.index != null ? ingredients[amountFor.index] : undefined
    return (
      <FoodDetail
        food={amountFor.food}
        initial={current ? { grams: current.grams, portionLabel: 'g', qty: current.grams } : undefined}
        submitLabel={current ? 'Update ingredient' : 'Add ingredient'}
        onClose={() => setAmountFor(null)}
        onDelete={current ? () => { setIngredients((l) => l.filter((_, i) => i !== amountFor.index)); setAmountFor(null) } : undefined}
        onSubmit={(a) => {
          const ing = { food: snapshot(amountFor.food), grams: a.grams, label: describeAmount(a) }
          setIngredients((l) => (amountFor.index != null ? l.map((x, i) => (i === amountFor.index ? ing : x)) : [...l, ing]))
          setAmountFor(null)
        }}
      />
    )
  }
  if (picking) {
    return (
      <Sheet title="Add ingredient" onClose={() => setPicking(false)}>
        <SearchPanel autoFocus onPick={(f) => { setPicking(false); setAmountFor({ food: f }) }} />
      </Sheet>
    )
  }

  return (
    <Sheet
      title={existing ? 'Edit recipe' : 'New recipe'}
      onClose={onClose}
      right={existing && <button className="px-2 text-bad" onClick={async () => { await deleteWithUndo('recipes', existing.id, existing.name); onClose() }}>Delete</button>}
      footer={<Button className="w-full" disabled={!valid} onClick={() => submit()}>Save recipe</Button>}
    >
      <div className="space-y-4 p-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Mom's toor dal" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Servings"><NumberInput value={servings} onChange={setServings} /></Field>
          <Field label="Cooked weight (g)" hint="Weigh the finished pot (minus the pot) for accuracy.">
            <NumberInput value={cookedGrams} onChange={setCookedGrams} placeholder={fmt(n.rawGrams)} />
          </Field>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <h3 className="font-semibold">Ingredients</h3>
            <Button variant="ghost" className="h-9 px-2" onClick={() => setPicking(true)}><IconPlus /> Add</Button>
          </div>
          {ingredients.length === 0 ? (
            <p className="rounded-2xl bg-surface p-4 text-sm text-muted">Add the raw ingredients: dal, oil or ghee, vegetables, paneer…</p>
          ) : (
            <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">
              {ingredients.map((ing, i) => (
                <button key={i} onClick={() => setAmountFor({ food: ing.food, index: i })} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{ing.food.name}</div>
                    <div className="text-xs text-muted">{ing.label}</div>
                  </div>
                  <span className="tabular text-sm">{fmt(scale(ing.food.per100, ing.grams).kcal)} kcal</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {ingredients.length > 0 && (
          <Card>
            <div className="text-sm text-muted">Per serving ({fmt(n.servingGrams)} g)</div>
            <div className="tabular mt-1 text-lg">
              <b>{fmt(n.perServing.kcal)}</b> kcal · P {fmt(n.perServing.protein)} · C {fmt(n.perServing.carbs)} · F {fmt(n.perServing.fat)}
            </div>
            <div className="mt-1 text-xs text-muted">Whole recipe: {fmt(n.total.kcal)} kcal, {fmt(n.cookedGrams)} g</div>
          </Card>
        )}
      </div>
    </Sheet>
  )
}
