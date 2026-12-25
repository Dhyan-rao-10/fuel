import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { IconPlus, IconSearch } from '../../components/icons'
import { Button, Empty, Group, IconButton, Input, Row, Screen, ScreenTitle, Segmented, Sheet, Skeleton } from '../../components/ui'
import { alive, db, MEALS, type CustomFood, type Food, type Meal, type Recipe, type SavedMeal } from '../../db/db'
import { deleteWithUndo, logFood, type Amount } from '../../lib/actions'
import { dayKey } from '../../lib/dates'
import { currentMeal } from '../../lib/mealTimes'
import { shortName, shownAmount } from '../../lib/names'
import { fmt, scale } from '../../lib/nutrients'
import { foodHistory, foodKey, type LoggedFood } from '../../lib/recents'
import { recipeNutrition, recipeToFood } from '../../lib/recipes'
import { toast } from '../../lib/toast'
import { FoodList, FoodRow } from '../add/SearchPanel'
import { CustomFoodEditor } from '../food/CustomFoodEditor'
import { FoodDetail } from '../food/FoodDetail'
import { RecipeEditor } from './RecipeEditor'

type Seg = 'eaten' | 'mine' | 'recipes' | 'meals'
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)

/** Everything you eat, and the foods, recipes and meals you've made. */
export function Library() {
  const [seg, setSeg] = useState<Seg>('eaten')
  const [q, setQ] = useState('')
  const [recipe, setRecipe] = useState<Recipe | 'new' | null>(null)
  const [food, setFood] = useState<CustomFood | 'new' | null>(null)
  const [meal, setMeal] = useState<SavedMeal | null>(null)
  const [adding, setAdding] = useState<{ food: Food; last?: Amount; meal: Meal } | null>(null)

  const recipes = useLiveQuery(async () => (await db.recipes.toArray()).filter(alive).sort(byName), [])
  const meals = useLiveQuery(async () => (await db.meals.toArray()).filter(alive).sort(byName), [])
  const foods = useLiveQuery(async () => (await db.foods.toArray()).filter(alive).sort(byName), [])
  const favorites = useLiveQuery(async () => (await db.favorites.toArray()).filter(alive).map((f) => f.food), [])
  const [eaten, setEaten] = useState<LoggedFood[] | null>(null)
  useEffect(() => { void foodHistory().then((h) => setEaten(h.recent)) }, [])

  const open = async (f: Food, last?: Amount) => setAdding({ food: f, last, meal: await currentMeal() })
  const starred = new Set((favorites ?? []).map(foodKey))
  const list = 'divide-y divide-line border-y border-line'

  return (
    <>
      <Screen>
        <ScreenTitle right={(seg === 'recipes' || seg === 'mine') && !q && (
          <button onClick={() => (seg === 'recipes' ? setRecipe('new') : setFood('new'))} className="flex min-h-11 items-center gap-1 pl-3 font-semibold text-accent"><IconPlus /> New {seg === 'recipes' ? 'recipe' : 'food'}</button>
        )}>Foods</ScreenTitle>
        <div className="sticky top-0 z-10 bg-bg pt-1 pb-3">
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted"><IconSearch /></span>
            <Input value={q} onChange={(e) => setQ(e.target.value)} type="search" enterKeyHint="search" placeholder="Search all foods" aria-label="Search all foods" className="pr-12 pl-11" />
            {q && <IconButton label="Clear" className="absolute inset-y-0 right-0 my-auto" onClick={() => setQ('')}>✕</IconButton>}
          </div>
        </div>

        {q.trim() ? <FoodList q={q} onPick={open} /> : (
          <>
            <Segmented value={seg} onChange={setSeg} options={[
              { value: 'eaten', label: 'Eaten' }, { value: 'mine', label: 'My foods' }, { value: 'recipes', label: 'Recipes' }, { value: 'meals', label: 'Meals' },
            ]} />
            <div className="pt-4">
              {seg === 'eaten' && (!eaten || !favorites ? <Skeleton rows={6} /> : !eaten.length && !favorites.length ? <Empty>Foods you log will show up here.</Empty> : (
                <>
                  {favorites.length > 0 && (
                    <>
                      <h2 className="pb-1 text-sm text-muted">Favourites</h2>
                      <div className={list}>{favorites.map((f) => {
                        const last = eaten.find((l) => foodKey(l.food) === foodKey(f))?.amount
                        return <FoodRow key={f.id} food={f} grams={last?.grams} detail={last && shownAmount(f, last)} onClick={() => void open(f, last)} />
                      })}</div>
                      <h2 className="pt-5 pb-1 text-sm text-muted">Recent</h2>
                    </>
                  )}
                  <div className={list}>
                    {eaten.filter((l) => !starred.has(foodKey(l.food))).map((l) => (
                      <FoodRow key={foodKey(l.food)} food={l.food} grams={l.amount.grams} detail={shownAmount(l.food, l.amount)} onClick={() => void open(l.food, l.amount)} />
                    ))}
                  </div>
                </>
              ))}

              {seg === 'mine' && (!foods ? <Skeleton /> : foods.length ? (
                <div className={list}>{foods.map((f) => <FoodRow key={f.id} food={f} onClick={() => setFood(f)} />)}</div>
              ) : <Empty>Foods you scan from a label or type in yourself are kept here.</Empty>)}

              {seg === 'recipes' && (!recipes ? <Skeleton /> : recipes.length ? (
                <div className={list}>
                  {recipes.map((r) => (
                    <FoodRow key={r.id} food={recipeToFood(r)} detail={`${r.servings} serving${r.servings === 1 ? '' : 's'} · ${fmt(recipeNutrition(r).perServing.protein)} g protein each`} onClick={() => setRecipe(r)} />
                  ))}
                </div>
              ) : <Empty>Save something you cook, like dal, then add a serving in one tap.</Empty>)}

              {seg === 'meals' && (!meals ? <Skeleton /> : meals.length ? (
                <Group className="pt-0">
                  {meals.map((m) => (
                    <Row key={m.id} title={m.name} detail={`${m.items.length} food${m.items.length === 1 ? '' : 's'}`} value={`${fmt(m.items.reduce((s, i) => s + (scale(i.food.per100, i.grams).kcal ?? 0), 0))} kcal`} onClick={() => setMeal(m)} />
                  ))}
                </Group>
              ) : <Empty>On Today, tap ••• next to a meal, then Save as a meal.</Empty>)}
            </div>
          </>
        )}
      </Screen>

      {adding && (
        <FoodDetail
          food={adding.food}
          initial={adding.last}
          day={{ date: dayKey() }}
          meal={adding.meal}
          onMealChange={(m) => setAdding({ ...adding, meal: m })}
          submitLabel={`Add to today's ${MEALS.find((m) => m.id === adding.meal)!.label.toLowerCase()}`}
          onClose={() => setAdding(null)}
          onSubmit={async (a) => {
            await logFood(dayKey(), adding.meal, adding.food, a, adding.food.source === 'ai')
            toast(`Added ${shortName(adding.food)} to ${MEALS.find((m) => m.id === adding.meal)!.label.toLowerCase()}`)
            setAdding(null)
          }}
        />
      )}
      {recipe && <RecipeEditor existing={recipe === 'new' ? undefined : recipe} onClose={() => setRecipe(null)} />}
      {food && <CustomFoodEditor existing={food === 'new' ? undefined : food} onClose={() => setFood(null)} onSaved={() => setFood(null)} />}
      {meal && (
        <Sheet
          title={meal.name}
          size="auto"
          onClose={() => setMeal(null)}
          footer={<Button variant="danger" className="w-full" onClick={async () => { await deleteWithUndo('meals', meal.id, meal.name); setMeal(null) }}>Delete meal</Button>}
        >
          <div className="px-4">
            <Group className="pt-1">
              {meal.items.map((it, i) => (
                <Row key={i} title={shortName(it.food)} detail={shownAmount(it.food, it)} value={`${fmt(scale(it.food.per100, it.grams).kcal)} kcal`} />
              ))}
            </Group>
          </div>
        </Sheet>
      )}
    </>
  )
}
