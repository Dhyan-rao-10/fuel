import { lazy, Suspense, useCallback, useRef, useState } from 'react'
import { IconBarcode, IconBolt, IconCamera, IconSearch, IconText } from '../../components/icons'
import { toast } from '../../lib/toast'
import { Button, Field, Input, NumberInput, Segmented, Sheet, Spinner } from '../../components/ui'
import { cx } from '../../lib/cx'
import { MEALS, newId, type Food, type Meal, type SavedMeal } from '../../db/db'
import { logFood, logSavedMeal } from '../../lib/actions'
import type { AiLabel, AiMeal } from '../../lib/api'
import { lookupBarcode } from '../../lib/openFoodFacts'
import { AiReview } from '../ai/AiReview'
import { DescribePanel, LabelPanel, PhotoPanel } from '../ai/AiPanels'
import { CustomFoodEditor, type FoodDraft } from '../food/CustomFoodEditor'
import { FoodDetail } from '../food/FoodDetail'
import { SearchPanel } from './SearchPanel'

// The barcode decoder (zxing, ~1 MB of WebAssembly) loads only when you open the scanner.
const Scanner = lazy(() => import('../scan/Scanner').then((m) => ({ default: m.Scanner })))

type Tab = 'search' | 'scan' | 'photo' | 'describe' | 'quick'
const TABS: { id: Tab; label: string; icon: () => React.ReactNode }[] = [
  { id: 'search', label: 'Search', icon: IconSearch },
  { id: 'scan', label: 'Scan', icon: IconBarcode },
  { id: 'photo', label: 'Photo', icon: IconCamera },
  { id: 'describe', label: 'Describe', icon: IconText },
  { id: 'quick', label: 'Quick', icon: IconBolt },
]

type ScanState =
  | { step: 'camera' }
  | { step: 'looking'; code: string }
  | { step: 'missing'; code: string; offline: boolean }
  | { step: 'label'; code: string }

export function AddSheet({ date, meal: initialMeal, initialTab = 'search', onClose }: {
  date: string
  meal: Meal
  initialTab?: Tab
  onClose: () => void
}) {
  const [tab, setTab] = useState<Tab>(initialTab)
  const loggingMeal = useRef(false)
  const [meal, setMeal] = useState<Meal>(initialMeal)
  const [detail, setDetail] = useState<Food | null>(null)
  const [scan, setScan] = useState<ScanState>({ step: 'camera' })
  const [draft, setDraft] = useState<FoodDraft | null>(null)
  const [aiResult, setAiResult] = useState<AiMeal | null>(null)
  const [added, setAdded] = useState(0)

  const onCode = useCallback(async (code: string) => {
    setScan({ step: 'looking', code })
    const r = await lookupBarcode(code)
    if (r.status === 'found') {
      setDetail(r.food)
      setScan({ step: 'camera' })
    } else {
      setScan({ step: 'missing', code, offline: r.status === 'offline' })
    }
  }, [])

  const onLabel = (l: AiLabel, code?: string) => {
    setDraft({ name: l.name, brand: l.brand, barcode: code, servingGrams: l.servingGrams, per100: l.per100, source: 'label' })
  }

  const bump = (n: number, what: string) => {
    setAdded((a) => a + n)
    toast(`Added ${what}`)
  }

  if (detail) {
    return (
      <FoodDetail
        food={detail}
        meal={meal}
        onMealChange={setMeal}
        onClose={() => setDetail(null)}
        onSubmit={async (a) => {
          await logFood(date, meal, detail, a)
          setDetail(null)
          bump(1, detail.name)
        }}
      />
    )
  }
  if (draft) {
    return (
      <CustomFoodEditor
        draft={draft}
        title="Check the label"
        onClose={() => setDraft(null)}
        onSaved={(f) => { setDraft(null); setScan({ step: 'camera' }); setDetail(f) }}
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
        onDone={(n) => { setAiResult(null); bump(n, `${n} item${n === 1 ? '' : 's'}`) }}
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
              onClick={() => { setTab(t.id); setScan({ step: 'camera' }) }}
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
          onPick={setDetail}
          onLogMeal={async (m: SavedMeal) => {
            if (loggingMeal.current) return
            loggingMeal.current = true
            try { await logSavedMeal(m, date, meal); bump(m.items.length, m.name) } finally { setTimeout(() => (loggingMeal.current = false), 500) }
          }}
        />
      )}

      {tab === 'scan' && (
        scan.step === 'camera' ? <Suspense fallback={<div className="flex justify-center py-16"><Spinner className="text-muted" /></div>}><Scanner onCode={(c) => void onCode(c)} /></Suspense>
          : scan.step === 'looking' ? (
            <div className="flex items-center justify-center gap-2 py-16 text-muted"><Spinner /> Looking up {scan.code}…</div>
          ) : scan.step === 'missing' ? (
            <div className="space-y-3 p-4">
              <p className="text-muted">
                {scan.offline
                  ? `You're offline, so ${scan.code} couldn't be looked up.`
                  : `${scan.code} isn't in Open Food Facts yet. Save it once and it'll scan instantly next time.`}
              </p>
              {!scan.offline && <Button className="w-full" onClick={() => setScan({ step: 'label', code: scan.code })}>Read the label with AI</Button>}
              <Button variant="secondary" className="w-full" onClick={() => setDraft({ barcode: scan.code })}>Type the label values</Button>
              <Button variant="ghost" className="w-full" onClick={() => setScan({ step: 'camera' })}>Scan again</Button>
            </div>
          ) : (
            <LabelPanel barcode={scan.code} onResult={(l) => onLabel(l, scan.code)} />
          )
      )}

      {tab === 'photo' && <PhotoPanel onResult={setAiResult} />}
      {tab === 'describe' && <DescribePanel onResult={setAiResult} />}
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
