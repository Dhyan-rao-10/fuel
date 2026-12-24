import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { IconPlus } from '../../components/icons'
import { Button, Empty, Segmented, Sheet } from '../../components/ui'
import { alive, db, type CustomFood, type Favorite, type Recipe, type SavedMeal } from '../../db/db'
import { deleteWithUndo, describeAmount } from '../../lib/actions'
import { fmt, scale } from '../../lib/nutrients'
import { recipeNutrition, recipeToFood } from '../../lib/recipes'
import { FoodRow } from '../add/SearchPanel'
import { CustomFoodEditor } from '../food/CustomFoodEditor'
import { RecipeEditor } from './RecipeEditor'

type Seg = 'recipes' | 'meals' | 'foods' | 'favorites'

export function Library() {
  const [seg, setSeg] = useState<Seg>('recipes')
  const [recipe, setRecipe] = useState<Recipe | 'new' | null>(null)
  const [food, setFood] = useState<CustomFood | 'new' | null>(null)
  const [meal, setMeal] = useState<SavedMeal | null>(null)

  const recipes = useLiveQuery(async () => (await db.recipes.toArray()).filter(alive).sort((a, b) => a.name.localeCompare(b.name)), [])
  const meals = useLiveQuery(async () => (await db.meals.toArray()).filter(alive).sort((a, b) => a.name.localeCompare(b.name)), [])
  const foods = useLiveQuery(async () => (await db.foods.toArray()).filter(alive).sort((a, b) => a.name.localeCompare(b.name)), [])
  const favorites = useLiveQuery(async () => (await db.favorites.toArray()).filter(alive), [])

  return (
    <div className="pb-6">
      <header className="flex items-center justify-between px-4 pt-2 pb-3">
        <h1 className="text-2xl font-semibold">Library</h1>
        {(seg === 'recipes' || seg === 'foods') && (
          <Button variant="ghost" className="h-9 px-2" onClick={() => (seg === 'recipes' ? setRecipe('new') : setFood('new'))}>
            <IconPlus /> New
          </Button>
        )}
      </header>
      <div className="px-4">
        <Segmented value={seg} onChange={setSeg} options={[
          { value: 'recipes', label: 'Recipes' }, { value: 'meals', label: 'Meals' },
          { value: 'foods', label: 'My foods' }, { value: 'favorites', label: 'Favourites' },
        ]} />
      </div>

      <div className="mt-3 divide-y divide-line">
        {seg === 'recipes' && (recipes?.length ? recipes.map((r) => {
          const n = recipeNutrition(r)
          return <FoodRow key={r.id} food={recipeToFood(r)} detail={`${r.servings} serving${r.servings === 1 ? '' : 's'} · ${fmt(n.perServing.protein)} g protein${r.servings === 1 ? '' : ' each'}`} onClick={() => setRecipe(r)} />
        }) : <Empty>Save home recipes like dal, sabzi or a protein shake once, then log a serving in one tap.</Empty>)}

        {seg === 'meals' && (meals?.length ? meals.map((m) => {
          const kcal = m.items.reduce((s, i) => s + (scale(i.food.per100, i.grams).kcal ?? 0), 0)
          return (
            <button key={m.id} onClick={() => setMeal(m)} className="flex w-full items-center px-4 py-3 text-left">
              <div className="min-w-0 flex-1"><div className="truncate">{m.name}</div><div className="text-xs text-muted">{m.items.length} items</div></div>
              <span className="tabular text-sm">{fmt(kcal)} kcal</span>
            </button>
          )
        }) : <Empty>On the Today screen, tap ··· next to a meal and choose "Save as a meal".</Empty>)}

        {seg === 'foods' && (foods?.length ? foods.map((f) => (
          <FoodRow key={f.id} food={f} detail={f.barcode ? `Barcode ${f.barcode}` : undefined} onClick={() => setFood(f)} />
        )) : <Empty>Foods you add by hand or by reading a label with AI appear here.</Empty>)}

        {seg === 'favorites' && (favorites?.length ? favorites.map((f) => (
          <FavoriteRow key={f.id} fav={f} />
        )) : <Empty>Tap the star on any food to keep it at the top of Search.</Empty>)}
      </div>

      {recipe && <RecipeEditor existing={recipe === 'new' ? undefined : recipe} onClose={() => setRecipe(null)} />}
      {food && (
        <CustomFoodEditor
          existing={food === 'new' ? undefined : food}
          onClose={() => setFood(null)}
          onSaved={() => setFood(null)}
        />
      )}
      {meal && (
        <Sheet
          title={meal.name}
          onClose={() => setMeal(null)}
          footer={<Button variant="danger" className="w-full" onClick={async () => { await deleteWithUndo('meals', meal.id, meal.name); setMeal(null) }}>Delete meal</Button>}
        >
          <div className="divide-y divide-line">
            {meal.items.map((it, i) => (
              <div key={i} className="flex px-4 py-3">
                <div className="min-w-0 flex-1"><div className="truncate">{it.food.name}</div><div className="text-xs text-muted">{describeAmount(it)}</div></div>
                <span className="tabular text-sm">{fmt(scale(it.food.per100, it.grams).kcal)} kcal</span>
              </div>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  )
}

function FavoriteRow({ fav }: { fav: Favorite }) {
  return (
    <div className="flex items-center">
      <div className="min-w-0 flex-1"><FoodRow food={fav.food} onClick={() => {}} /></div>
      <button className="px-4 text-sm text-bad" onClick={() => deleteWithUndo('favorites', fav.id, fav.food.name)}>Remove</button>
    </div>
  )
}
