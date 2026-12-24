import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { ActionSheet } from '../../components/ActionSheet'
import { IconChevron, IconPlus, IconSpark } from '../../components/icons'
import { toast } from '../../lib/toast'
import { Button, Card, MacroBar, NumberInput, Sheet, SourceTag } from '../../components/ui'
import { cx } from '../../lib/cx'
import { alive, db, MEALS, save, type DayStatus, type Food, type LogEntry, type Meal } from '../../db/db'
import { entryNutrients, totalsOf, useEntries, useTargets, useTrend } from '../../db/hooks'
import { copyMeal, deleteWithUndo, describeAmount, logWeight, saveMealTemplate, snapshot, updateEntry } from '../../lib/actions'
import { remember } from '../../lib/aiMemory'
import { addDays, prettyDay, weighInStreak } from '../../lib/dates'
import { fmt } from '../../lib/nutrients'
import { mealNow } from '../../lib/suggest'
import { trendOn, weightProblem } from '../../lib/trend'
import { AddSheet } from '../add/AddSheet'
import { SearchPanel } from '../add/SearchPanel'
import { FoodDetail } from '../food/FoodDetail'
import { ScanSheet } from '../scan/ScanFood'
import { SuggestSheet } from '../suggest/SuggestSheet'
import { BackupNotice } from './BackupNotice'
import { NutrientsSheet } from './NutrientsSheet'

export function Today({ banner, today }: { banner?: React.ReactNode; today: string }) {
  const [date, setDate] = useState(today)
  const [lastToday, setLastToday] = useState(today)
  const entries = useEntries(date)
  const current = useTargets()
  const [adding, setAdding] = useState<{ meal: Meal; tab?: 'search' | 'scan' | 'photo' | 'describe' } | null>(null)
  const [editing, setEditing] = useState<LogEntry | null>(null)
  /** Choosing another food for the entry being edited. */
  const [swapping, setSwapping] = useState<'scan' | 'search' | null>(null)
  /** The entry as it was before the swap. */
  const [swappedFrom, setSwappedFrom] = useState<LogEntry | null>(null)
  const [asking, setAsking] = useState<Meal | null>(null)
  const [menu, setMenu] = useState<Meal | null>(null)
  const [naming, setNaming] = useState<Meal | null>(null)
  const [showNutrients, setShowNutrients] = useState(false)
  const day = useLiveQuery(async () => {
    const d = await db.days.get(date)
    return alive(d) ? d : null
  }, [date])
  const weight = useLiveQuery(async () => {
    const w = await db.weights.get(date)
    return alive(w) ? w.kg : null
  }, [date])

  const totals = totalsOf(entries ?? [])
  const t = current?.targets
  const eaten = totals.values.kcal
  const remaining = t ? t.kcal - eaten : 0
  const isToday = date === today

  // A new day has started: move on to it, unless you're looking at another day or in the middle of something.
  if (today !== lastToday && !adding && !editing && !asking && !menu && !naming && !showNutrients) {
    setLastToday(today)
    if (date === lastToday) setDate(today)
  }

  const closeEditor = () => { setEditing(null); setSwappedFrom(null); setSwapping(null) }
  /** Same amount in grams, different food. Nothing is saved until you tap Save. */
  const swapFood = (food: Food) => {
    if (!editing) return
    setSwappedFrom(swappedFrom ?? (entries ?? []).find((e) => e.id === editing.id) ?? editing)
    setEditing({ ...editing, food: snapshot(food), aiEstimate: false, qty: editing.grams, portionLabel: 'g' })
    setSwapping(null)
  }

  const byMeal = (m: Meal) => (entries ?? []).filter((e) => e.meal === m)

  return (
    <div className="space-y-4 px-4 pb-6">
      <header className="flex items-center justify-between pt-2">
        <button className="p-2 text-muted" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day"><IconChevron dir="left" /></button>
        <div className="flex items-center gap-2">
          {/* The native date picker, laid invisibly over the title, so any day is two taps away. */}
          <label className="relative px-2 py-1 text-[17px] font-semibold">
            {prettyDay(date)}
            <input
              type="date"
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              onClick={(e) => { try { e.currentTarget.showPicker() } catch { /* opens by itself on iPhone */ } }}
              className="absolute inset-0 size-full opacity-0"
              aria-label="Choose a day"
            />
          </label>
          {!isToday && <button className="rounded-full bg-accent-soft px-3 py-1 text-sm font-medium text-accent" onClick={() => setDate(today)}>Today</button>}
        </div>
        <button className="p-2 text-muted" onClick={() => setDate(addDays(date, 1))} aria-label="Next day"><IconChevron /></button>
      </header>

      {banner}
      {isToday && <BackupNotice />}

      <Card>
        <div className="flex items-end justify-between">
          <div>
            <div className={cx('tabular text-4xl font-semibold tracking-tight', remaining < 0 && 'text-warn')}>
              {fmt(Math.abs(remaining))}
            </div>
            <div className="text-sm text-muted">{remaining >= 0 ? 'kcal left' : 'kcal over'}</div>
            {t && <ProteinToGo eaten={totals.values.protein} target={t.protein} />}
          </div>
          <div className="tabular text-right text-sm text-muted">
            <div><b className="text-text">{fmt(eaten)}</b> eaten</div>
            <div>{t ? `${fmt(t.kcal)} target` : '–'}</div>
          </div>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${t ? Math.min(100, (eaten / t.kcal) * 100) : 0}%` }} />
        </div>
        <div className="mt-4 flex gap-4">
          <MacroBar label="Protein" value={totals.values.protein} target={t?.protein} color="var(--protein)" />
          <MacroBar label="Carbs" value={totals.values.carbs} target={t?.carbs} color="var(--carbs)" />
          <MacroBar label="Fat" value={totals.values.fat} target={t?.fat} color="var(--fat)" />
        </div>
      </Card>

      {isToday && (
        <button onClick={() => setAsking(mealNow())} className="flex w-full items-center gap-3 rounded-2xl bg-surface px-4 py-3 text-left active:bg-surface-2">
          <span className="text-accent"><IconSpark /></span>
          <span className="min-w-0 flex-1">
            <span className="block">Ask AI</span>
            <span className="block truncate text-xs text-muted">Get help with what to eat, based on your day</span>
          </span>
          <span className="text-muted"><IconChevron /></span>
        </button>
      )}

      <WeightRow date={date} kg={weight ?? undefined} isToday={isToday} />

      {MEALS.map((m) => {
        const list = byMeal(m.id)
        const kcal = list.reduce((s, e) => s + (entryNutrients(e).kcal ?? 0), 0)
        return (
          <section key={m.id}>
            <div className="flex items-center gap-2 pb-1">
              <h3 className="font-semibold">{m.label}</h3>
              <span className="tabular text-sm text-muted">{list.length ? `${fmt(kcal)} kcal` : ''}</span>
              <button className="ml-auto px-2 text-xl leading-none text-muted" onClick={() => setMenu(m.id)} aria-label={`${m.label} options`}>···</button>
              <button className="rounded-full bg-accent-soft p-1.5 text-accent" onClick={() => setAdding({ meal: m.id })} aria-label={`Add to ${m.label}`}>
                <IconPlus />
              </button>
            </div>
            {list.length > 0 && (
              <div className="divide-y divide-line overflow-hidden rounded-2xl bg-surface">
                {list.map((e) => {
                  const n = entryNutrients(e)
                  return (
                    <button key={e.id} onClick={() => setEditing(e)} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-surface-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{e.food.name}</div>
                        <div className="flex items-center gap-1.5 text-xs text-muted">
                          {e.aiEstimate && <SourceTag source="ai" />}
                          <span className="truncate">{describeAmount(e)}{e.food.brand && ` · ${e.food.brand}`}</span>
                        </div>
                      </div>
                      <div className="tabular shrink-0 text-right">
                        <div className="text-sm">{fmt(n.kcal)} <span className="text-xs text-muted">kcal</span></div>
                        <div className="space-x-1.5 text-xs text-muted">
                          <span>{Math.round(n.protein ?? 0)}<b className="font-semibold text-[var(--protein)]">P</b></span>
                          <span>{Math.round(n.carbs ?? 0)}<b className="font-semibold text-[var(--carbs)]">C</b></span>
                          <span>{Math.round(n.fat ?? 0)}<b className="font-semibold text-[var(--fat)]">F</b></span>
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}

      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={() => setShowNutrients(true)}>Nutrients</Button>
        <Button
          variant="secondary"
          className="flex-1"
          onClick={() => save<DayStatus>('days', { id: date, incomplete: !day?.incomplete })}
        >
          {day?.incomplete ? 'Marked incomplete' : 'Mark incomplete'}
        </Button>
      </div>
      {day?.incomplete && (
        <p className="text-center text-xs text-muted">This day is left out of your expenditure estimate.</p>
      )}
      {isToday && !entries?.length && (
        <p className="text-center text-sm text-muted">Tap + on a meal to log food. Scan, snap a photo or just describe it.</p>
      )}

      {adding && <AddSheet date={date} meal={adding.meal} initialTab={adding.tab} onClose={() => setAdding(null)} />}
      {editing && (
        <FoodDetail
          key={`${editing.id} ${editing.food.id}`}
          food={editing.food}
          initial={editing}
          day={{ date, replacing: editing.id }}
          meal={editing.meal}
          onMealChange={(meal) => setEditing({ ...editing, meal })}
          submitLabel="Save"
          note={swappedFrom ? `Replaces ${swappedFrom.food.name} (${describeAmount(swappedFrom)}, ${fmt(entryNutrients(swappedFrom).kcal)} kcal). Check the amount, then save.` : undefined}
          onSwap={(how, grams) => { if (grams > 0) setEditing({ ...editing, grams, qty: grams, portionLabel: 'g' }); setSwapping(how) }}
          onClose={closeEditor}
          onSubmit={async (a) => {
            await updateEntry(editing, { ...a, meal: editing.meal })
            // Next time the AI names this dish, start from the product you picked.
            if (swappedFrom?.food.source === 'ai') {
              await remember([{ names: [swappedFrom.food.name], food: editing.food, useAi: false, grams: a.grams }]).catch(() => {})
              toast(`Saved. I'll use this for “${swappedFrom.food.name}” next time.`)
            }
            closeEditor()
          }}
          onDelete={async () => { await deleteWithUndo('entries', editing.id, editing.food.name); closeEditor() }}
        />
      )}
      {editing && swapping === 'scan' && <ScanSheet onFood={swapFood} onClose={() => setSwapping(null)} />}
      {editing && swapping === 'search' && (
        <Sheet title="Choose the food" onClose={() => setSwapping(null)}><SearchPanel autoFocus onPick={swapFood} /></Sheet>
      )}
      {asking && <SuggestSheet date={date} meal={asking} entries={entries ?? []} targets={t} onClose={() => setAsking(null)} />}
      {menu && (
        <ActionSheet
          title={MEALS.find((x) => x.id === menu)!.label}
          onClose={() => setMenu(null)}
          actions={[
            ...(isToday ? [{ label: 'Ask AI', onClick: () => setAsking(menu) }] : []),
            { label: 'Scan a barcode', onClick: () => setAdding({ meal: menu, tab: 'scan' }) },
            { label: 'Snap a photo', onClick: () => setAdding({ meal: menu, tab: 'photo' }) },
            { label: `Copy from ${isToday ? 'yesterday' : prettyDay(addDays(date, -1))}`, onClick: async () => {
              const n = await copyMeal(addDays(date, -1), menu, date)
              toast(n ? `Copied ${n} item${n === 1 ? '' : 's'}` : 'Nothing to copy')
            } },
            ...(!isToday && byMeal(menu).length ? [{ label: 'Copy to today', onClick: async () => {
              const n = await copyMeal(date, menu, today)
              toast(`Copied ${n} item${n === 1 ? '' : 's'} to today`)
            } }] : []),
            ...(byMeal(menu).length ? [{ label: 'Save as a meal', onClick: () => setNaming(menu) }] : []),
          ]}
        />
      )}
      {naming && (
        <NameMeal
          defaultName={`My ${MEALS.find((x) => x.id === naming)!.label.toLowerCase()}`}
          onClose={() => setNaming(null)}
          onSave={async (name) => {
            await saveMealTemplate(name, byMeal(naming))
            setNaming(null)
            toast('Meal saved. Find it at the top of Search.')
          }}
        />
      )}
      {showNutrients && <NutrientsSheet date={date} entries={entries ?? []} onClose={() => setShowNutrients(false)} />}
    </div>
  )
}

/** Protein is the number that matters most for building muscle, so it gets its own line. */
function ProteinToGo({ eaten, target }: { eaten: number; target: number }) {
  const left = Math.round(target - eaten)
  return (
    <div className="mt-1 text-sm text-muted">
      {left > 0
        ? <><b className="tabular font-semibold text-[var(--protein)]">{left} g</b> protein to go</>
        : <b className="font-semibold text-[var(--protein)]">Protein target hit</b>}
    </div>
  )
}

function WeightRow({ date, kg, isToday }: { date: string; kg?: number; isToday: boolean }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState<number | undefined>(kg)
  const [problem, setProblem] = useState<string | null>(null)
  const trend = useTrend()
  const streak = useLiveQuery(async () => {
    const rows = await db.weights.toArray()
    return weighInStreak(new Set(rows.filter(alive).map((w) => w.id)), date)
  }, [date])
  if (!editing) {
    // Targets adapt from the weight trend, so a missing weigh-in today gets a gentle nudge.
    const nudge = isToday && kg == null
    return (
      <button
        onClick={() => { setValue(kg); setProblem(null); setEditing(true) }}
        className={cx('flex w-full items-center justify-between rounded-2xl bg-surface px-4 py-3 text-left', nudge && 'ring-1 ring-accent/60')}
      >
        <span>
          <span className="block text-muted">Weight</span>
          {nudge ? <span className="block text-xs text-muted">Best after waking, before eating</span>
            : streak && streak > 1 ? <span className="block text-xs text-muted">{streak}-day weigh-in streak</span> : null}
        </span>
        <span className="tabular">{kg != null ? `${fmt(kg, 1)} kg` : <span className="text-accent">Log weigh-in</span>}</span>
      </button>
    )
  }
  return (
    <form
      className="rounded-2xl bg-surface px-4 py-2"
      onSubmit={async (e) => {
        e.preventDefault()
        const p = weightProblem(value, trend && trendOn(trend, date))
        // An unlikely number needs a second tap on Save; an impossible one is refused.
        if (p && (p.sure || problem !== p.message)) return setProblem(p.message)
        await logWeight(date, value!)
        setEditing(false)
      }}
    >
      <div className="flex items-center gap-2">
        <span className="flex-1 text-muted">Weight (kg)</span>
        <NumberInput autoFocus className="h-9 w-20 text-right" value={value} onChange={setValue} aria-label="Weight in kg" />
        <Button type="submit" className="h-9">Save</Button>
        <Button type="button" variant="ghost" className="h-9 px-1" onClick={() => setEditing(false)}>Cancel</Button>
      </div>
      {problem && <p className="pt-2 pb-1 text-sm text-warn">{problem}</p>}
    </form>
  )
}

function NameMeal({ defaultName, onSave, onClose }: { defaultName: string; onSave: (n: string) => void; onClose: () => void }) {
  const [name, setName] = useState(defaultName)
  return (
    <Sheet title="Save meal" onClose={onClose} footer={<Button className="w-full" disabled={!name.trim()} onClick={() => onSave(name.trim())}>Save</Button>}>
      <div className="p-4">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="h-11 w-full rounded-xl border border-line bg-bg px-3" />
        <p className="mt-2 text-sm text-muted">Log this whole meal again in one tap from Search.</p>
      </div>
    </Sheet>
  )
}
