import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useRef, useState } from 'react'
import { ActionSheet } from '../../components/ActionSheet'
import { IconChevron, IconMore, IconPlus, IconScale, IconSpark } from '../../components/icons'
import { SwipeRow } from '../../components/SwipeRow'
import { Button, Group, IconButton, Input, Row, Screen, Sheet, SwitchRow } from '../../components/ui'
import { alive, db, MEALS, newId, save, saveMany, type DayStatus, type Food, type LogEntry, type Meal } from '../../db/db'
import { entryNutrients, totalsOf, useEntries, useTargets } from '../../db/hooks'
import { addedTo, copyMeal, countFoods, deleteWithUndo, saveMealTemplate, snapshot, undoAdd, updateEntry } from '../../lib/actions'
import { remember } from '../../lib/aiMemory'
import { cx } from '../../lib/cx'
import { addDays, prettyDay } from '../../lib/dates'
import { guessMeal, useMealTimes } from '../../lib/mealTimes'
import { listNames, shortName, shownAmount } from '../../lib/names'
import { fmt, scale } from '../../lib/nutrients'
import { toast } from '../../lib/toast'
import { useNow } from '../../lib/useToday'
import { loadEarlier, usualMeal, type UsualMeal } from '../../lib/usualMeal'
import { AddSheet, type AddStart } from '../add/AddSheet'
import { PickFood } from '../add/PickFood'
import { FoodDetail } from '../food/FoodDetail'
import { ScanSheet } from '../scan/ScanFood'
import { SuggestSheet } from '../suggest/SuggestSheet'
import { WeightSheet } from '../weight/WeightSheet'
import { BackupNotice } from './BackupNotice'
import { Dock } from './Dock'
import { NutrientsSheet } from './NutrientsSheet'

const labelOf = (m: Meal) => MEALS.find((x) => x.id === m)!.label

export function Today({ banner, today }: { banner?: React.ReactNode; today: string }) {
  const [date, setDate] = useState(today)
  const [lastToday, setLastToday] = useState(today)
  const entries = useEntries(date)
  const current = useTargets()
  const [adding, setAdding] = useState<{ meal: Meal; start: AddStart } | null>(null)
  const [editing, setEditing] = useState<LogEntry | null>(null)
  /** Choosing another food for the entry being edited, keeping this many grams. */
  const [swapping, setSwapping] = useState<{ how: 'scan' | 'search'; grams: number } | null>(null)
  const [asking, setAsking] = useState<{ meal: Meal; question?: string } | null>(null)
  const [menu, setMenu] = useState<Meal | null>(null)
  const [naming, setNaming] = useState<Meal | null>(null)
  const [weighing, setWeighing] = useState(false)
  const [showNutrients, setShowNutrients] = useState(false)
  const day = useLiveQuery(async () => {
    const d = await db.days.get(date)
    return alive(d) ? d : null
  }, [date])
  const weight = useLiveQuery(async () => {
    const w = await db.weights.get(date)
    return alive(w) ? w.kg : null
  }, [date])
  const earlier = useLiveQuery(() => loadEarlier(date), [date])
  const times = useMealTimes()
  const clock = useNow()

  const totals = totalsOf(entries ?? [])
  const t = current?.targets
  const eaten = totals.values.kcal
  const remaining = t ? t.kcal - eaten : 0
  const proteinLeft = t ? Math.round(t.protein - totals.values.protein) : 0
  const isToday = date === today

  // A new day has started: move on to it, unless you're looking at another day or in the middle of something.
  if (today !== lastToday && !adding && !editing && !asking && !menu && !naming && !showNutrients && !weighing) {
    setLastToday(today)
    if (date === lastToday) setDate(today)
  }

  const byMeal = (m: Meal) => (entries ?? []).filter((e) => e.meal === m)
  const now: Meal = times && entries ? guessMeal(times, clock, isToday ? entries : []) : 'breakfast'
  // The meal you're about to have goes first, so it never needs scrolling to.
  const meals = isToday && !byMeal(now).length ? [...MEALS.filter((m) => m.id === now), ...MEALS.filter((m) => m.id !== now)] : MEALS
  const usual = useMemo(() => new Map(MEALS.map((m) => [m.id, usualMeal(earlier ?? [], m.id)])), [earlier])
  /** On another day, the box adds to the first meal that's still empty. */
  const nextMeal = isToday ? now : MEALS.find((m) => !byMeal(m.id).length)?.id ?? 'dinner'

  const swapFood = async (food: Food) => {
    if (!editing || !swapping) return
    const was = (entries ?? []).find((e) => e.id === editing.id) ?? editing
    const grams = Math.round(swapping.grams) || Math.round(was.grams)
    setSwapping(null); setEditing(null)
    await updateEntry(was, { food: snapshot(food), aiEstimate: false, grams, qty: grams, portionLabel: 'g', meal: editing.meal })
    // Next time the AI names this dish, start from the product you picked.
    if (was.food.source === 'ai') await remember([{ names: [was.food.name], food, useAi: false, grams }]).catch(() => {})
    toast(`Changed to ${shortName(food)}, ${grams} g`, { label: 'Undo', run: () => void updateEntry(was, {}) })
  }

  const ready = entries && earlier && times && current
  return (
    <>
      <Screen dock={<Dock onStart={(start) => setAdding({ meal: nextMeal, start })} />}>
        <header className="flex min-h-14 items-center pt-1">
          <IconButton label="Previous day" className="-ml-3" onClick={() => setDate(addDays(date, -1))}><IconChevron dir="left" /></IconButton>
          {/* The iPhone's own date picker, laid invisibly over the title. */}
          <label className="relative flex min-h-11 min-w-0 items-center gap-1 rounded-lg has-focus-visible:outline-2 has-focus-visible:outline-accent">
            <h1 className="truncate text-2xl font-bold tracking-tight">{prettyDay(date, today)}</h1>
            <span className="text-muted"><IconChevron dir="down" small /></span>
            <input
              type="date"
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              onClick={(e) => { try { e.currentTarget.showPicker() } catch { /* opens by itself on iPhone */ } }}
              className="absolute inset-0 size-full opacity-0"
              aria-label="Choose a day"
            />
          </label>
          {!isToday && <IconButton label="Next day" onClick={() => setDate(addDays(date, 1))}><IconChevron /></IconButton>}
          <button
            onClick={() => setWeighing(true)}
            className={cx('tabular ml-auto flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 font-medium', isToday && weight === null ? 'bg-accent-soft text-accent' : 'bg-surface')}
          >
            <IconScale /> {weight != null ? `${fmt(weight, 1)} kg` : 'Weigh in'}
          </button>
        </header>

        {!ready ? null : (
          <>
            <section aria-label="What's left" className="pt-1">
              <p className="tabular flex flex-wrap items-baseline justify-between gap-x-3">
                <span><b className={cx('text-4xl font-bold tracking-tight', remaining < 0 && 'text-warn')}>{fmt(Math.abs(remaining))}</b> <span className="text-lg text-muted">{remaining >= 0 ? 'kcal left' : 'kcal over'}</span></span>
                {t && <span className="text-sm text-muted">Eaten {fmt(eaten)} / {fmt(t.kcal)}</span>}
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-accent transition-[width] duration-500 ease-ios" style={{ width: `${t ? Math.min(100, (eaten / t.kcal) * 100) : 0}%` }} />
              </div>
              <button onClick={() => setShowNutrients(true)} className="tabular -mx-2 flex min-h-11 w-[calc(100%+1rem)] flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-2 py-2 text-sm active:opacity-60">
                <span className="sr-only">See the whole day's nutrients.</span>
                <span>{proteinLeft > 0 ? <><b className="font-semibold text-protein">{proteinLeft} g</b> protein to go</> : <b className="font-semibold text-good">Protein done</b>}</span>
                <span className="text-muted">Carbs {Math.round(totals.values.carbs)}{t && ` / ${t.carbs}`}</span>
                <span className="text-muted">Fat {Math.round(totals.values.fat)}{t && ` / ${t.fat}`}</span>
              </button>
            </section>

            {banner}
            {isToday && <BackupNotice />}

            {meals.map((m) => (
              <MealSection
                key={m.id}
                label={m.label}
                list={byMeal(m.id)}
                usual={usual.get(m.id)}
                onAsk={isToday && m.id === now ? () => setAsking({ meal: m.id }) : undefined}
                onMenu={() => setMenu(m.id)}
                onAdd={() => setAdding({ meal: m.id, start: { how: 'type' } })}
                onOpen={setEditing}
                onAddUsual={async (items) => {
                  const at = Date.now()
                  const rows = items.map((l, i) => ({ id: newId(), date, meal: m.id, food: snapshot(l.food), ...l.amount, aiEstimate: l.ai, createdAt: at + i }))
                  await saveMany<LogEntry>('entries', rows)
                  toast(addedTo(countFoods(rows.length), m.id, date), undoAdd(rows.map((r) => r.id)))
                }}
              />
            ))}

            <Group className="pt-8">
              <Row title="Fibre, vitamins and minerals" onClick={() => setShowNutrients(true)} />
              <SwitchRow
                title="I didn't log everything"
                detail={day?.incomplete ? 'This day is left out of your averages and target' : undefined}
                on={!!day?.incomplete}
                onChange={(on) => void save<DayStatus>('days', { id: date, incomplete: on })}
              />
            </Group>
          </>
        )}
      </Screen>

      {weighing && <WeightSheet day={date} onClose={() => setWeighing(false)} />}
      {adding && (
        <AddSheet
          date={date}
          meal={adding.meal}
          start={adding.start}
          onAsk={isToday ? (question, meal) => { setAdding(null); setAsking({ meal, question }) } : undefined}
          onClose={() => setAdding(null)}
        />
      )}
      {editing && (
        <FoodDetail
          food={editing.food}
          initial={editing}
          day={{ date, replacing: editing.id }}
          meal={editing.meal}
          onMealChange={(meal) => setEditing({ ...editing, meal })}
          submitLabel="Save"
          onSwap={editing.food.source === 'quick' ? undefined : (how, grams) => setSwapping({ how, grams })}
          onClose={() => setEditing(null)}
          onSubmit={async (a) => { await updateEntry(editing, { ...a, meal: editing.meal }); setEditing(null) }}
          onDelete={async () => { await deleteWithUndo('entries', editing.id, shortName(editing.food)); setEditing(null) }}
        />
      )}
      {editing && swapping?.how === 'scan' && <ScanSheet onFood={swapFood} onClose={() => setSwapping(null)} />}
      {editing && swapping?.how === 'search' && <PickFood title="What was it?" grams={Math.round(swapping.grams) || Math.round(editing.grams)} onPick={swapFood} onClose={() => setSwapping(null)} />}
      {asking && <SuggestSheet date={date} meal={asking.meal} question={asking.question} entries={entries ?? []} targets={t} onClose={() => setAsking(null)} />}
      {menu && (
        <ActionSheet
          title={labelOf(menu)}
          onClose={() => setMenu(null)}
          actions={[
            ...(isToday ? [{ label: 'Ask AI what to eat', onClick: () => setAsking({ meal: menu }) }] : []),
            { label: `Copy from ${isToday ? 'yesterday' : prettyDay(addDays(date, -1), today)}`, onClick: async () => {
              const ids = await copyMeal(addDays(date, -1), menu, date)
              if (ids.length) toast(addedTo(countFoods(ids.length), menu, date), undoAdd(ids))
              else toast(`No ${labelOf(menu).toLowerCase()} logged that day`)
            } },
            ...(!isToday && byMeal(menu).length ? [{ label: 'Copy to today', onClick: async () => {
              const ids = await copyMeal(date, menu, today)
              toast(`Copied ${countFoods(ids.length)} to today`, undoAdd(ids))
            } }] : []),
            ...(byMeal(menu).length ? [{ label: 'Save as a meal', onClick: () => setNaming(menu) }] : []),
          ]}
        />
      )}
      {naming && (
        <NameMeal
          defaultName={`My ${labelOf(naming).toLowerCase()}`}
          onClose={() => setNaming(null)}
          onSave={async (name) => {
            await saveMealTemplate(name, byMeal(naming))
            setNaming(null)
            toast('Saved. It shows when you add food.')
          }}
        />
      )}
      {showNutrients && <NutrientsSheet date={date} entries={entries ?? []} onClose={() => setShowNutrients(false)} />}
    </>
  )
}

function MealSection({ label, list, usual, onAsk, onMenu, onAdd, onOpen, onAddUsual }: {
  label: string
  list: LogEntry[]
  usual?: UsualMeal
  onAsk?: () => void
  onMenu: () => void
  onAdd: () => void
  onOpen: (e: LogEntry) => void
  onAddUsual: (items: UsualMeal['items']) => Promise<void>
}) {
  const kcal = list.reduce((s, e) => s + (entryNutrients(e).kcal ?? 0), 0)
  const usualKcal = usual?.items.reduce((s, l) => s + (scale(l.food.per100, l.amount.grams).kcal ?? 0), 0) ?? 0
  const adding = useRef(false)
  return (
    <section className="pt-3">
      <div className="flex min-h-11 items-center">
        <h2 className="text-lg font-semibold">{label}</h2>
        {list.length > 0 && <span className="tabular pl-2 text-sm text-muted">{fmt(kcal)} kcal</span>}
        <span className="ml-auto" />
        {onAsk && <button onClick={onAsk} className="flex min-h-11 items-center gap-1 px-2 font-medium text-accent"><IconSpark /> Ask AI</button>}
        <IconButton label={`More for ${label.toLowerCase()}`} onClick={onMenu}><IconMore /></IconButton>
        <IconButton label={`Add to ${label.toLowerCase()}`} className="-mr-2 text-accent" onClick={onAdd}><IconPlus /></IconButton>
      </div>
      {list.length > 0 ? (
        <div className="divide-y divide-line border-t border-line">
          {list.map((e) => {
            const n = entryNutrients(e)
            return (
              <SwipeRow key={e.id} label="Delete" onAction={() => void deleteWithUndo('entries', e.id, shortName(e.food))}>
                <button onClick={() => onOpen(e)} className="flex min-h-15 w-full items-center gap-3 py-2 text-left active:opacity-60">
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2">{shortName(e.food)}</span>
                    <span className="block truncate text-xs text-muted">{[shownAmount(e.food, e), e.food.brand, e.aiEstimate && 'AI estimate'].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="tabular shrink-0 text-right">
                    <span className="block">{fmt(n.kcal)}<span className="text-xs text-muted"> kcal</span></span>
                    <span className="block text-xs text-muted">{Math.round(n.protein ?? 0)} g protein</span>
                  </span>
                </button>
              </SwipeRow>
            )
          })}
        </div>
      ) : usual ? (
        <div className="flex items-center gap-3 rounded-2xl bg-surface py-2.5 pr-2.5 pl-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted">{usual.kind === 'usual' ? 'Your usual' : `From ${prettyDay(usual.date!).replace('Yesterday', 'yesterday')}`}</p>
            <p className="line-clamp-2 text-sm">{listNames(usual.items.map((l) => shortName(l.food)))}</p>
          </div>
          <button
            className="tabular min-h-11 shrink-0 rounded-full bg-accent px-4 font-semibold text-on-accent transition active:scale-95"
            aria-label={`Add your ${label.toLowerCase()}: ${usual.items.map((l) => shortName(l.food)).join(', ')}, ${fmt(usualKcal)} kcal`}
            onClick={async () => {
              if (adding.current) return
              adding.current = true
              try { await onAddUsual(usual.items) } finally { setTimeout(() => { adding.current = false }, 500) }
            }}
          >
            Add {fmt(usualKcal)}
          </button>
        </div>
      ) : (
        <button onClick={onAdd} className="min-h-13 w-full rounded-2xl bg-surface px-4 text-left text-sm text-muted active:bg-surface-2">Nothing yet</button>
      )}
    </section>
  )
}

function NameMeal({ defaultName, onSave, onClose }: { defaultName: string; onSave: (n: string) => void; onClose: () => void }) {
  const [name, setName] = useState(defaultName)
  return (
    <Sheet title="Save as a meal" size="auto" onClose={onClose} footer={<Button className="w-full" disabled={!name.trim()} onClick={() => onSave(name.trim())}>Save</Button>}>
      <div className="px-4 pt-1 pb-2">
        <Input autoFocus aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <p className="pt-2 text-sm text-muted">Then add it all in one tap.</p>
      </div>
    </Sheet>
  )
}
