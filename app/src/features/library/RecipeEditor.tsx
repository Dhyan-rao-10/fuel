import { useState } from 'react'
import { IconPlus } from '../../components/icons'
import { Button, Field, Group, Input, NumberInput, Row, Sheet } from '../../components/ui'
import { newId, save, type Food, type Recipe, type RecipeIngredient } from '../../db/db'
import { deleteWithUndo, describeAmount, snapshot } from '../../lib/actions'
import { shortName, tidyPortion } from '../../lib/names'
import { fmt, scale } from '../../lib/nutrients'
import { recipeNutrition } from '../../lib/recipes'
import { PickFood } from '../add/PickFood'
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

  const current = amountFor?.index != null ? ingredients[amountFor.index] : undefined

  return (
    <>
      <Sheet
        title={existing ? 'Edit recipe' : 'New recipe'}
        onClose={onClose}
        footer={
          <div className="flex gap-2">
            {existing && <Button variant="danger" onClick={async () => { await deleteWithUndo('recipes', existing.id, existing.name); onClose() }}>Delete</Button>}
            <Button className="flex-1" disabled={!valid} onClick={() => submit()}>Save</Button>
          </div>
        }
      >
        <div className="space-y-4 px-4 pt-1 pb-4">
          <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Toor dal" /></Field>
          <Group title="Ingredients" className="pt-0">
            {ingredients.map((ing, i) => (
              <Row key={i} title={shortName(ing.food)} detail={tidyPortion(ing.label)} value={`${fmt(scale(ing.food.per100, ing.grams).kcal)} kcal`} onClick={() => setAmountFor({ food: ing.food, index: i })} />
            ))}
            <button onClick={() => setPicking(true)} className="flex min-h-14 w-full items-center gap-2 px-4 font-medium text-accent active:bg-surface-2"><IconPlus /> Add an ingredient</button>
          </Group>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Servings"><NumberInput value={servings} onChange={setServings} /></Field>
            <Field label="Cooked weight (g)" hint="Weigh it without the pot. Optional.">
              <NumberInput value={cookedGrams} onChange={setCookedGrams} placeholder={n.rawGrams ? fmt(n.rawGrams) : undefined} />
            </Field>
          </div>
          {ingredients.length > 0 && (
            <div className="rounded-2xl bg-surface p-4">
              <p className="text-sm text-muted">One serving, {fmt(n.servingGrams)} g</p>
              <p className="tabular pt-1"><b className="text-2xl font-bold">{fmt(n.perServing.kcal)}</b> kcal</p>
              <p className="tabular text-sm text-muted">Protein {fmt(n.perServing.protein)} g · Carbs {fmt(n.perServing.carbs)} g · Fat {fmt(n.perServing.fat)} g</p>
              <p className="tabular pt-2 text-xs text-muted">Whole recipe: {fmt(n.total.kcal)} kcal, {fmt(n.cookedGrams)} g</p>
            </div>
          )}
        </div>
      </Sheet>
      {picking && <PickFood title="Add an ingredient" onClose={() => setPicking(false)} onPick={(f) => { setPicking(false); setAmountFor({ food: f }) }} />}
      {amountFor && (
        <FoodDetail
          food={amountFor.food}
          initial={current ? { grams: current.grams, portionLabel: 'g', qty: current.grams } : undefined}
          submitLabel={current ? 'Done' : 'Add to recipe'}
          deleteLabel="Remove"
          onClose={() => setAmountFor(null)}
          onDelete={current ? () => { setIngredients((l) => l.filter((_, i) => i !== amountFor.index)); setAmountFor(null) } : undefined}
          onSubmit={(a) => {
            const ing = { food: snapshot(amountFor.food), grams: a.grams, label: describeAmount(a) }
            setIngredients((l) => (amountFor.index != null ? l.map((x, i) => (i === amountFor.index ? ing : x)) : [...l, ing]))
            setAmountFor(null)
          }}
        />
      )}
    </>
  )
}
