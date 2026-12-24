import { useCallback, useRef, useState } from 'react'
import { IconBarcode, IconBolt, IconCamera, IconSearch, IconText } from '../../components/icons'
import { toast } from '../../lib/toast'
import { Button, Field, Input, NumberInput, Segmented, Sheet } from '../../components/ui'
import { cx } from '../../lib/cx'
import { MEALS, newId, softDelete, type Food, type Meal, type SavedMeal } from '../../db/db'
import { describeAmount, logFood, logSavedMeal, type Amount } from '../../lib/actions'
import type { AiMeal } from '../../lib/api'
import { loadDraft, saveDraft } from '../../lib/draft'
import { AiReview } from '../ai/AiReview'
import { DescribePanel, PhotoPanel } from '../ai/AiPanels'
import { usePhoto } from '../ai/usePhoto'
import { FoodDetail } from '../food/FoodDetail'
import { ScanFood } from '../scan/ScanFood'
import { SearchPanel } from './SearchPanel'

type Tab = 'search' | 'scan' | 'photo' | 'describe' | 'quick'
const TABS: { id: Tab; label: string; icon: () => React.ReactNode }[] = [
  { id: 'search', label: 'Search', icon: IconSearch },
  { id: 'scan', label: 'Scan', icon: IconBarcode },
  { id: 'photo', label: 'Photo', icon: IconCamera },
  { id: 'describe', label: 'Describe', icon: IconText },
  { id: 'quick', label: 'Quick', icon: IconBolt },
]

export function AddSheet({ date, meal: initialMeal, initialTab = 'search', onClose }: {
  date: string
  meal: Meal
  initialTab?: Tab
  onClose: () => void
}) {
  const [tab, setTab] = useState<Tab>(initialTab)
  const loggingMeal = useRef(false)
  const [meal, setMeal] = useState<Meal>(initialMeal)
  const [detail, setDetail] = useState<{ food: Food; last?: Amount } | null>(null)
  const [scans, setScans] = useState(0)
  const [aiResult, setAiResult] = useState<AiMeal | null>(null)
  const [added, setAdded] = useState(0)
  const photo = usePhoto()
  const [description, setDescription] = useState(() => loadDraft())
  const describe = (text: string) => { setDescription(text); saveDraft(text) }

  const onScanned = useCallback((food: Food) => setDetail({ food }), [])

  const bump = (n: number, what: string) => {
    setAdded((a) => a + n)
    toast(`Added ${what}`)
  }

  if (detail) {
    return (
      <FoodDetail
        food={detail.food}
        initial={detail.last}
        day={{ date }}
        meal={meal}
        onMealChange={setMeal}
        onClose={() => setDetail(null)}
        onSubmit={async (a) => {
          await logFood(date, meal, detail.food, a, detail.food.source === 'ai')
          setDetail(null)
          bump(1, detail.food.name)
        }}
      />
    )
  }
  if (aiResult) {
    return (
      <AiReview
        result={aiResult}
        date={date}
        meal={meal}
        onClose={() => setAiResult(null)}
        onDone={(n) => { setAiResult(null); if (tab === 'photo') photo.reset(); else describe(''); bump(n, `${n} item${n === 1 ? '' : 's'}`) }}
      />
    )
  }

  return (
    <Sheet
      title={`Add to ${MEALS.find((m) => m.id === meal)!.label}`}
      onClose={onClose}
      right={added > 0 && <button onClick={onClose} className="px-2 font-semibold text-accent">Done</button>}
      footer={
        <nav className="grid grid-cols-5 gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => { setTab(t.id); setScans(scans + 1) }}
              className={cx('flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11px]', tab === t.id ? 'text-accent' : 'text-muted')}
            >
              <t.icon />
              {t.label}
            </button>
          ))}
        </nav>
      }
    >
      <div className="px-4 pt-3">
        <Segmented value={meal} onChange={setMeal} options={MEALS.map((m) => ({ value: m.id, label: m.label }))} />
      </div>

      {tab === 'search' && (
        <SearchPanel
          meal={meal}
          onPick={(food, last) => setDetail({ food, last })}
          onAgain={async ({ food, amount, ai }) => {
            const e = await logFood(date, meal, food, amount, ai)
            setAdded((n) => n + 1)
            toast(`Added ${describeAmount(amount)} · ${food.name}`, {
              label: 'Undo', run: () => { void softDelete('entries', e.id); setAdded((n) => n - 1) },
            })
          }}
          onLogMeal={async (m: SavedMeal) => {
            if (loggingMeal.current) return
            loggingMeal.current = true
            try { await logSavedMeal(m, date, meal); bump(m.items.length, m.name) } finally { setTimeout(() => (loggingMeal.current = false), 500) }
          }}
        />
      )}

      {tab === 'scan' && <ScanFood key={scans} onFood={onScanned} />}

      {tab === 'photo' && <PhotoPanel photo={photo} onResult={setAiResult} />}
      {tab === 'describe' && <DescribePanel text={description} onText={describe} onResult={setAiResult} />}
      {tab === 'quick' && <QuickAdd onAdd={async (food) => { await logFood(date, meal, food, { grams: 100, qty: 1, portionLabel: 'quick add' }); bump(1, food.name) }} />}
    </Sheet>
  )
}

function QuickAdd({ onAdd }: { onAdd: (f: Food) => Promise<void> }) {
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
    setName(''); setKcal(undefined); setProtein(undefined); setCarbs(undefined); setFat(undefined)
  }
  return (
    <div className="space-y-4 p-4">
      <p className="text-sm text-muted">For when you just know the numbers, like a restaurant menu that lists calories.</p>
      <Field label="Description (optional)"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Office canteen thali" /></Field>
      <Field label="Calories (kcal)"><NumberInput value={kcal} onChange={setKcal} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Protein g"><NumberInput value={protein} onChange={setProtein} /></Field>
        <Field label="Carbs g"><NumberInput value={carbs} onChange={setCarbs} /></Field>
        <Field label="Fat g"><NumberInput value={fat} onChange={setFat} /></Field>
      </div>
      <Button className="w-full" disabled={!kcal} onClick={() => submit()}>Add</Button>
    </div>
  )
}
