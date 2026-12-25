import { useEffect, useState } from 'react'
import { IconChevron, IconPlus } from '../../components/icons'
import { LeftAfter } from '../../components/LeftAfter'
import { SwipeRow } from '../../components/SwipeRow'
import { Button, PillSelect, Segmented, Sheet, Skeleton, Spinner } from '../../components/ui'
import { cx } from '../../lib/cx'
import { MEALS, newId, saveMany, type CustomFood, type Food, type LogEntry, type Meal } from '../../db/db'
import { addedTo, countFoods, undoAdd, describeAmount, snapshot, type Amount } from '../../lib/actions'
import { loadMemory, recall, remember } from '../../lib/aiMemory'
import { lookupDish, type AiItem, type AiMeal } from '../../lib/api'
import { bestMatch } from '../../lib/foodIndex'
import { labelledGrams } from '../../lib/portions'
import { fmt, scale, type Nutrients } from '../../lib/nutrients'
import { listedFood, unlisted } from '../../lib/restaurant'
import { shortName, SOURCE_NAME } from '../../lib/names'
import { toast } from '../../lib/toast'
import { PickFood } from '../add/PickFood'
import { FoodDetail } from '../food/FoodDetail'
import { ScanSheet } from '../scan/ScanFood'

interface Row {
  id: string
  ai: AiItem
  match?: Food
  use: 'db' | 'ai'
  grams: number
  /** The first guess, so Less and More stay put while you choose. */
  guess: number
  /** How the amount reads once you've changed it: it's no longer the 2 rotis the AI saw. */
  label?: string
  /** A food you added here yourself. */
  own?: boolean
  /** Grams you logged for this dish last time, offered as a one-tap fix when the AI's guess differs. */
  lastGrams?: number
  /** The match came from your own earlier correction. */
  remembered?: boolean
  /** A restaurant dish you named: its listed nutrition, looked up online. */
  web?: { status: 'loading' | 'found' | 'none'; source?: string; url?: string; note?: string; reason?: string; country?: string; estimated?: string[] }
}

function aiFood(item: AiItem): Food {
  const g = item.grams > 0 ? item.grams : 100
  const f = 100 / g
  const per100: Nutrients = {
    kcal: item.kcal * f, protein: item.protein * f, carbs: item.carbs * f, fat: item.fat * f,
    ...(item.fiber != null ? { fiber: item.fiber * f } : {}),
  }
  return { id: `ai:${newId()}`, name: item.name, source: 'ai', per100, portions: [{ label: `${item.qty} ${item.unit}`, grams: g }] }
}

const timestamp = () => Date.now()
const sameGuess = (grams: number) => ({ grams, guess: grams })

const byWeight = (unit: string) => /^(g(ra?ms?)?|ml)$/i.test(unit)

/** "2 rotis (80 g)", or the amount you chose instead. */
const loggedLabel = (r: Row) => r.label ?? (byWeight(r.ai.unit) ? `${r.grams} g` : `${r.ai.qty} ${r.ai.unit} (${r.grams} g)`)

/** "eggs" as one of them, for a portion you can count: "1 egg". */
const singular = (unit: string) => unit.replace(/(ss|x|ch|sh)es$/i, '$1').replace(/([^s])s$/i, '$1')

/** What will be logged: the matched food or the AI's own estimate. */
const rowFood = (r: Row): Food => (r.use === 'db' && r.match ? r.match : aiFood(r.ai))

/** The food with the AI's own unit as its first portion, so "2 rotis" can become 3. */
function countable(r: Row): { food: Food; amount: Amount } {
  const food = rowFood(r)
  const { qty, unit } = r.ai
  const grams = { grams: r.grams, qty: r.grams, portionLabel: 'g' }
  if (r.own || byWeight(unit) || !(qty > 0) || !(r.guess > 0)) return { food, amount: grams }
  const each = { label: `1 ${singular(unit)}`, grams: r.guess / qty }
  const n = Math.round((r.grams / each.grams) * 100) / 100
  const same = (label: string) => label.toLowerCase() === each.label.toLowerCase()
  return {
    food: { ...food, portions: [each, ...(food.source === 'ai' ? [] : food.portions.filter((p) => !same(p.label)))] },
    amount: Number.isInteger(n * 2) ? { grams: r.grams, qty: n, portionLabel: each.label } : grams,
  }
}

/** Round enough to say out loud. */
const round = (g: number) => (g >= 40 ? Math.round(g / 10) * 10 : Math.max(1, Math.round(g)))

/** Below this the AI is guessing the amount, so it's worth a look. */
const SURE = 0.75

function rowNutrients(r: Row): Nutrients {
  return scale(rowFood(r).per100, r.grams)
}

/**
 * "AI identifies, the database quantifies": each item the AI found is matched to the food
 * database, whose numbers are usually more reliable than the model's. You can switch any item to
 * the AI's own estimate, change the match, fix the grams, or drop it.
 */
export function AiReview({ result, date, meal: initialMeal, suggested, onDone, onClose }: {
  result: AiMeal
  /** These are meal ideas you picked, not food the AI recognised. */
  suggested?: boolean
  date: string
  meal: Meal
  onDone: () => void
  onClose: () => void
}) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [meal, setMeal] = useState<Meal>(initialMeal)
  const [picking, setPicking] = useState<number | null>(null)
  const [scanning, setScanning] = useState<number | null>(null)
  const [editing, setEditing] = useState<number | null>(null)
  /** Adding a food the AI missed: true while choosing it, then the food. */
  const [missing, setMissing] = useState<{ food: Food; last?: Amount } | true | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadMemory().catch(() => ({})).then((mem) => Promise.all(result.items.map(async (ai): Promise<Row> => {
      const id = newId()
      const grams = Math.round(ai.grams)
      // You gave the numbers yourself: nothing replaces them.
      if (ai.given) return { id, ai, use: 'ai', grams, guess: grams }
      const learned = recall(mem, ai.name, ai.search)
      const lastGrams = learned && Math.abs(learned.grams - grams) > Math.max(10, grams * 0.1) ? learned.grams : undefined
      // You corrected this dish before: start from what you chose then.
      if (learned?.food) return { id, ai, match: learned.food, use: 'db', grams, guess: grams, lastGrams, remembered: true }
      // A restaurant dish: its listed nutrition is looked up online below; until then, the AI's estimate.
      if (ai.brand) return { id, ai, use: 'ai', grams, guess: grams, lastGrams, web: { status: 'loading' } }
      const hit = await bestMatch(ai.search || ai.name, ai.grams > 0 ? (ai.kcal / ai.grams) * 100 : undefined).catch(() => undefined)
      const match = hit?.food
      // Trust the match only if it is in the same ballpark as the AI's estimate.
      const dbKcal = match ? scale(match.per100, ai.grams).kcal ?? 0 : 0
      const plausible = match && ai.kcal > 0 && dbKcal / ai.kcal > 0.5 && dbKcal / ai.kcal < 2
      const use = learned?.useAi || !plausible ? 'ai' : 'db'
      // "1 scoop" of a food with a labelled scoop: trust the label's weight over the AI's guess.
      const labelled = use === 'db' && match ? labelledGrams(match, ai.qty, ai.unit) : undefined
      return { id, ai, match, use, grams: labelled ?? grams, guess: labelled ?? grams, lastGrams }
    }))).then((r) => {
      if (cancelled) return
      setRows(r)
      r.forEach((row) => {
        if (row.web?.status !== 'loading') return
        const done = (patch: Partial<Row>) => !cancelled && setRows((rs) => rs && rs.map((x) => (x.id === row.id ? { ...x, ...patch } : x)))
        lookupDish(row.ai.brand!, row.ai.name)
          .then((l) => {
            if (!l.found) return done({ web: { status: 'none', reason: l.reason } })
            const food = listedFood(l, row.ai)
            // "2 slices": a share of the listed serving; otherwise the whole serving.
            done({ match: food, use: 'db', ...sameGuess(labelledGrams(food, row.ai.qty, row.ai.unit) ?? food.portions[0].grams), web: { status: 'found', source: l.source, url: l.url, note: l.note, country: l.country, estimated: unlisted(l) } })
          })
          .catch(() => done({ web: { status: 'none', reason: "Couldn't reach the server to look it up." } }))
      })
    })
    return () => { cancelled = true }
  }, [result])

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs!.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const included = rows?.filter((r) => r.grams > 0) ?? []
  const total = included.reduce((s, r) => s + (rowNutrients(r).kcal ?? 0), 0)
  const protein = included.reduce((s, r) => s + (rowNutrients(r).protein ?? 0), 0)

  const [busy, setBusy] = useState(false)
  const logAll = async () => {
    if (busy) return
    setBusy(true)
    let ids: string[]
    try {
      const foods: CustomFood[] = []
      const now = timestamp()
      const entries = included.map((r, i): LogEntry => {
        let food = rowFood(r)
        // A restaurant dish with the numbers you gave: saved in your foods, so search and the AI find it next time.
        if (food.source === 'ai' && r.ai.given && r.ai.brand) {
          food = { ...food, id: `custom:${newId()}`, source: 'custom', brand: r.ai.brand }
          foods.push({ ...food, updatedAt: now })
        }
        // Keep restaurant dishes found online in your foods, so search finds them next time.
        if (food.source === 'web') foods.push({ ...food, updatedAt: now })
        return {
          id: newId(), date, meal, food: snapshot(food), grams: r.grams, qty: 1,
          portionLabel: loggedLabel(r),
          aiEstimate: r.use === 'ai' && !r.ai.given, createdAt: now + i, updatedAt: now,
        }
      })
      if (foods.length) await saveMany<CustomFood>('foods', foods)
      ids = entries.map((e) => e.id)
      await saveMany<LogEntry>('entries', entries) // all or nothing, so trying again can't log half a meal twice
    } catch {
      setBusy(false)
      toast("Couldn't save that. Please try again.")
      return
    }
    // Only a match you turned down counts as preferring the AI; no match at all is not a preference.
    await remember(included.filter((r) => !r.own).map((r) => ({
      names: [r.ai.name, r.ai.search], food: r.match, useAi: r.use === 'ai' && r.match != null, grams: r.grams,
    }))).catch(() => {})
    toast(addedTo(countFoods(included.length), meal, date), undoAdd(ids))
    onDone()
  }

  const remove = (i: number) => {
    const row = rows![i]
    setEditing(null)
    setRows((rs) => rs!.filter((_, j) => j !== i))
    toast(`Removed ${row.ai.name}`, { label: 'Undo', run: () => setRows((rs) => rs && [...rs.slice(0, i), row, ...rs.slice(i)]) })
  }
  const setMatch = (i: number, f: Food) => {
    update(i, { match: f, use: 'db', remembered: false })
    setPicking(null); setScanning(null)
  }
  const looking = !!rows?.some((r) => r.web?.status === 'loading')
  const edited = editing != null ? rows?.[editing] : undefined

  return (
    <>
      <Sheet
        title={suggested ? 'Check and add' : 'Is this right?'}
        size="auto"
        onClose={onClose}
        right={<PillSelect label="Meal" value={meal} onChange={setMeal} options={MEALS.map((m) => ({ value: m.id, label: m.label }))} />}
        footer={rows && rows.length > 0 && (
          <div className="space-y-3">
            {included.length > 0 && <LeftAfter date={date} kcal={total} protein={protein} />}
            {/* Adding now would save the AI's guess for a dish whose real numbers are on their way. */}
            <Button className="w-full" disabled={!included.length || busy || looking} onClick={() => logAll()}>
              {looking ? <><Spinner /> Checking the menu…</> : `Add ${countFoods(included.length)}`}
            </Button>
            {looking && <Button variant="ghost" className="w-full" disabled={busy} onClick={() => logAll()}>Don't wait, use the AI's guess</Button>}
          </div>
        )}
      >
        <div className="px-4 pb-2">
          {!rows ? <Skeleton rows={4} /> : (
            <>
              {rows.length > 0 && (
                <p className="tabular pb-3"><b className="text-2xl font-bold">{fmt(total)}</b> kcal <span className="text-sm text-muted">· {fmt(protein)} g protein</span></p>
              )}
              {rows.length === 0 && <p className="py-8 text-center text-muted">{result.items.length ? 'Nothing left to add.' : "The AI didn't find any food. Try another photo, or say what it was."}</p>}
              <div className="divide-y divide-line border-y border-line empty:hidden">
                {rows.map((r, i) => (
                  <SwipeRow key={r.id} label="Remove" onAction={() => remove(i)}>
                    <ItemRow row={r} suggested={suggested} onOpen={() => setEditing(i)} onGrams={(g) => update(i, { grams: g, label: g === r.guess ? undefined : `${g} g` })} />
                  </SwipeRow>
                ))}
              </div>
              <button onClick={() => setMissing(true)} className="flex min-h-14 w-full items-center gap-2 text-accent"><IconPlus /> Something missing</button>
              {result.notes && <p className="pb-2 text-xs text-muted">{result.notes}</p>}
            </>
          )}
        </div>
      </Sheet>

      {editing != null && edited && (
        <ItemEditor
          key={`${editing} ${edited.match?.id} ${edited.use} ${edited.grams}`}
          row={edited}
          onUse={(use, grams) => (use === 'db' && !edited.match ? setPicking(editing) : update(editing, { use, grams, label: grams === edited.grams ? edited.label : `${grams} g` }))}
          onSwap={(how, grams) => {
            if (grams > 0 && Math.round(grams) !== edited.grams) update(editing, { grams: Math.round(grams), label: `${Math.round(grams)} g` })
            if (how === 'scan') setScanning(editing); else setPicking(editing)
          }}
          onRemove={() => remove(editing)}
          onClose={() => setEditing(null)}
          onSubmit={(a) => {
            const grams = Math.round(a.grams)
            const said = a.portionLabel === 'g' ? `${grams} g` : `${describeAmount(a)}${/\d\s*(g|ml)\)?$/i.test(describeAmount(a)) ? '' : ` (${grams} g)`}`
            if (grams !== edited.grams) update(editing, { grams, label: said })
            setEditing(null)
          }}
        />
      )}
      {picking != null && <PickFood title="What was it?" grams={rows?.[picking]?.grams} onClose={() => setPicking(null)} onPick={(f) => setMatch(picking, f)} />}
      {scanning != null && <ScanSheet onClose={() => setScanning(null)} onFood={(f) => setMatch(scanning, f)} />}
      {missing === true && <PickFood title="What's missing?" onClose={() => setMissing(null)} onPick={(food, last) => setMissing({ food, last })} />}
      {missing && missing !== true && (
        <FoodDetail
          food={missing.food}
          initial={missing.last}
          onClose={() => setMissing(null)}
          onSubmit={(a) => {
            const grams = Math.round(a.grams)
            const n = scale(missing.food.per100, grams)
            const ai: AiItem = {
              name: shortName(missing.food), brand: missing.food.brand, search: '', qty: a.qty, unit: a.portionLabel, grams,
              kcal: n.kcal ?? 0, protein: n.protein ?? 0, carbs: n.carbs ?? 0, fat: n.fat ?? 0, fiber: undefined, confidence: 1, given: false,
            }
            setRows((rs) => [...rs!, { id: newId(), ai, match: missing.food, use: 'db', grams, guess: grams, label: describeAmount(a), own: true }])
            setMissing(null)
          }}
        />
      )}
    </>
  )
}

/** One food: tap to change it. Less and More only show when the AI wasn't sure of the amount. */
function ItemRow({ row: r, suggested, onOpen, onGrams }: { row: Row; suggested?: boolean; onOpen: () => void; onGrams: (g: number) => void }) {
  const n = rowNutrients(r)
  const listed = r.web?.status === 'found' && r.use === 'db' && r.match?.source === 'web'
  const unsure = !suggested && !r.ai.given && !r.own && !listed && r.web?.status !== 'loading' && r.ai.confidence < SURE
  const last = r.lastGrams
  const choices = unsure || last != null ? [
    last != null && last < r.guess ? { grams: last, label: 'Last time' } : { grams: round(r.guess * 0.67), label: 'Less' },
    { grams: r.guess, label: byWeight(r.ai.unit) ? 'This much' : `${r.ai.qty} ${r.ai.unit}` },
    last != null && last > r.guess ? { grams: last, label: 'Last time' } : { grams: round(r.guess * 1.33), label: 'More' },
  ] : []
  return (
    <div className="pb-1">
      <button onClick={onOpen} className="flex min-h-16 w-full items-center gap-2 py-2 text-left active:opacity-60">
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2">{r.ai.name}</span>
          <span className="block text-xs text-muted">
            {loggedLabel(r)}{r.ai.brand && ` · ${r.ai.brand}`}
          </span>
          {r.web?.status === 'loading' && <span className="flex items-center gap-1.5 text-xs text-muted"><Spinner className="size-3.5" /> Checking the menu…</span>}
          {r.web?.status === 'none' && r.use === 'ai' && <span className="block text-xs text-warn">Not on their menu online, so this is an estimate</span>}
          {listed && foreign(r) && <span className="block text-xs text-warn">From the {r.web!.country} menu. India's may differ</span>}
        </span>
        <span className="tabular">{fmt(n.kcal)}<span className="text-xs text-muted"> kcal</span></span>
        <span className="text-muted"><IconChevron small /></span>
      </button>
      {choices.length > 0 && (
        <div className="pb-3">
          <p className="pb-1.5 text-xs text-warn">{unsure ? 'Not sure how much. Is this right?' : 'You had a different amount last time'}</p>
          <div className="grid grid-cols-3 gap-2">
            {choices.map((c, i) => (
              <button
                key={i}
                aria-pressed={r.grams === c.grams}
                onClick={() => onGrams(c.grams)}
                className={cx('min-h-13 min-w-0 rounded-xl border-2 px-1 py-1 text-sm transition', r.grams === c.grams ? 'border-accent bg-accent-soft' : 'border-transparent bg-surface')}
              >
                <span className="block truncate font-medium">{c.label}</span>
                <span className="tabular block text-xs text-muted">{c.grams} g</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

const foreign = (r: Row) => !!r.web?.country && !/india/i.test(r.web.country)

/** Everything about one food: the amount, where its numbers come from, and which food it is. */
function ItemEditor({ row: r, onUse, ...p }: {
  row: Row
  onUse: (use: Row['use'], grams: number) => void
  onSwap: (how: 'scan' | 'search', grams: number) => void
  onRemove: () => void
  onClose: () => void
  onSubmit: (a: Amount) => void
}) {
  const { food, amount } = countable(r)
  const est = r.web?.estimated ?? []
  return (
    <FoodDetail
      food={{ ...food, name: r.use === 'ai' ? r.ai.name : food.name }}
      initial={amount}
      submitLabel="Done"
      onSubmit={p.onSubmit}
      onDelete={p.onRemove}
      deleteLabel="Remove"
      onClose={p.onClose}
      onSwap={p.onSwap}
    >
      {!r.own && (
        <section className="pt-5">
          <h3 className="pb-1.5 text-lg font-semibold">Use the numbers from</h3>
          <Segmented
            value={r.use}
            onChange={(use) => onUse(use, r.grams)}
            options={[
              { value: 'db', label: !r.match ? 'Pick a food' : r.match.source === 'web' ? 'Restaurant' : SOURCE_NAME[r.match.source] },
              { value: 'ai', label: r.ai.given ? 'What you said' : 'AI estimate' },
            ]}
          />
          <p className="pt-2 text-xs text-muted">
            {r.ai.given ? 'You gave the calories for this one.' : `The AI's guess was ${r.ai.qty} ${r.ai.unit}, ${fmt(r.ai.grams)} g, ${fmt(r.ai.kcal)} kcal.`}
            {r.remembered && r.use === 'db' && ' You picked this food last time.'}
            {r.web?.status === 'found' && r.use === 'db' && r.match?.source === 'web' && (
              <>
                {' '}Listed by {r.web.url ? <a href={r.web.url} target="_blank" rel="noreferrer" className="text-accent underline">{r.web.source}</a> : r.web.source}.
                {r.web.note && ` ${r.web.note}`}
                {est.length > 0 && ` The ${new Intl.ListFormat('en').format(est)} ${est.length > 1 ? "aren't" : "isn't"} listed, so ${est.length > 1 ? 'those are estimates' : "that's an estimate"}.`}
              </>
            )}
            {r.web?.status === 'none' && ` ${r.web.reason ?? "This dish isn't listed online."}`}
          </p>
        </section>
      )}
    </FoodDetail>
  )
}
