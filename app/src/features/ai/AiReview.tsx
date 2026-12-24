import { useEffect, useState } from 'react'
import { IconBarcode } from '../../components/icons'
import { LeftAfter } from '../../components/LeftAfter'
import { Button, Card, NumberInput, QuickAdjust, Segmented, Sheet, SourceTag, Spinner } from '../../components/ui'
import { cx } from '../../lib/cx'
import { MEALS, newId, saveMany, type CustomFood, type Food, type LogEntry, type Meal } from '../../db/db'
import { snapshot } from '../../lib/actions'
import { loadMemory, recall, remember } from '../../lib/aiMemory'
import { lookupDish, providerLabel, type AiItem, type AiMeal } from '../../lib/api'
import { bestMatch } from '../../lib/foodIndex'
import { labelledGrams } from '../../lib/portions'
import { fmt, scale, type Nutrients } from '../../lib/nutrients'
import { listedFood, unlisted } from '../../lib/restaurant'
import { toast } from '../../lib/toast'
import { SearchPanel } from '../add/SearchPanel'
import { ScanSheet } from '../scan/ScanFood'

interface Row {
  ai: AiItem
  match?: Food
  use: 'db' | 'ai'
  grams: number
  include: boolean
  /** You changed the grams yourself. */
  edited?: boolean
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

/** "2 rotis (80 g)", or just the grams once you've changed them: it's no longer the 2 rotis the AI saw. */
function loggedLabel(r: Row): string {
  return r.edited || /^g(ra?ms?)?$/i.test(r.ai.unit) ? `${r.grams} g` : `${r.ai.qty} ${r.ai.unit} (${r.grams} g)`
}

function rowNutrients(r: Row): Nutrients {
  return r.use === 'db' && r.match ? scale(r.match.per100, r.grams) : scale(aiFood(r.ai).per100, r.grams)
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
  onDone: (count: number) => void
  onClose: () => void
}) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [meal, setMeal] = useState<Meal>(initialMeal)
  const [picking, setPicking] = useState<number | null>(null)
  const [scanning, setScanning] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadMemory().catch(() => ({})).then((mem) => Promise.all(result.items.map(async (ai): Promise<Row> => {
      const grams = Math.round(ai.grams)
      // You gave the numbers yourself: nothing replaces them.
      if (ai.given) return { ai, use: 'ai', grams, include: true }
      const learned = recall(mem, ai.name, ai.search)
      const lastGrams = learned && Math.abs(learned.grams - grams) > Math.max(10, grams * 0.1) ? learned.grams : undefined
      // You corrected this dish before: start from what you chose then.
      if (learned?.food) return { ai, match: learned.food, use: 'db', grams, include: true, lastGrams, remembered: true }
      // A restaurant dish: its listed nutrition is looked up online below; until then, the AI's estimate.
      if (ai.brand) return { ai, use: 'ai', grams, include: true, lastGrams, web: { status: 'loading' } }
      const hit = await bestMatch(ai.search || ai.name, ai.grams > 0 ? (ai.kcal / ai.grams) * 100 : undefined).catch(() => undefined)
      const match = hit?.food
      // Trust the match only if it is in the same ballpark as the AI's estimate.
      const dbKcal = match ? scale(match.per100, ai.grams).kcal ?? 0 : 0
      const plausible = match && ai.kcal > 0 && dbKcal / ai.kcal > 0.5 && dbKcal / ai.kcal < 2
      const use = learned?.useAi || !plausible ? 'ai' : 'db'
      // "1 scoop" of a food with a labelled scoop: trust the label's weight over the AI's guess.
      const labelled = use === 'db' && match ? labelledGrams(match, ai.qty, ai.unit) : undefined
      return { ai, match, use, grams: labelled ?? grams, include: true, lastGrams }
    }))).then((r) => {
      if (cancelled) return
      setRows(r)
      r.forEach((row, i) => {
        if (row.web?.status !== 'loading') return
        const done = (patch: Partial<Row>) => !cancelled && setRows((rs) => rs && rs.map((x, j) => (j === i ? { ...x, ...patch } : x)))
        lookupDish(row.ai.brand!, row.ai.name)
          .then((l) => {
            if (!l.found) return done({ web: { status: 'none', reason: l.reason } })
            const food = listedFood(l, row.ai)
            // "2 slices": a share of the listed serving; otherwise the whole serving.
            done({ match: food, use: 'db', grams: labelledGrams(food, row.ai.qty, row.ai.unit) ?? food.portions[0].grams, web: { status: 'found', source: l.source, url: l.url, note: l.note, country: l.country, estimated: unlisted(l) } })
          })
          .catch(() => done({ web: { status: 'none', reason: "Couldn't reach the server to look it up." } }))
      })
    })
    return () => { cancelled = true }
  }, [result])

  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs!.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const included = rows?.filter((r) => r.include && r.grams > 0) ?? []
  const total = included.reduce((s, r) => s + (rowNutrients(r).kcal ?? 0), 0)
  const protein = included.reduce((s, r) => s + (rowNutrients(r).protein ?? 0), 0)

  const [busy, setBusy] = useState(false)
  const logAll = async () => {
    if (busy) return
    setBusy(true)
    try {
      const foods: CustomFood[] = []
      const now = timestamp()
      const entries = included.map((r, i): LogEntry => {
        let food = r.use === 'db' && r.match ? r.match : aiFood(r.ai)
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
      await saveMany<LogEntry>('entries', entries) // all or nothing, so trying again can't log half a meal twice
    } catch {
      setBusy(false)
      toast("Couldn't save that. Please try again.")
      return
    }
    // Only a match you turned down counts as preferring the AI; no match at all is not a preference.
    await remember(included.map((r) => ({
      names: [r.ai.name, r.ai.search], food: r.match, useAi: r.use === 'ai' && r.match != null, grams: r.grams,
    }))).catch(() => {})
    onDone(included.length)
  }

  if (picking != null) {
    return (
      <Sheet title="Choose a match" onClose={() => setPicking(null)}>
        <SearchPanel autoFocus onPick={(f) => { update(picking, { match: f, use: 'db' }); setPicking(null) }} />
      </Sheet>
    )
  }

  if (scanning != null) {
    return (
      <ScanSheet
        onClose={() => setScanning(null)}
        onFood={(f) => { update(scanning, { match: f, use: 'db', remembered: false }); setScanning(null) }}
      />
    )
  }

  return (
    <Sheet
      title={suggested ? 'Check before adding' : 'Check what the AI found'}
      onClose={onClose}
      footer={
        <div className="space-y-2">
          {rows && included.length > 0 && <LeftAfter date={date} kcal={total} protein={protein} />}
          <Button className="w-full" disabled={!included.length || busy} onClick={() => logAll()}>
            Log {included.length} item{included.length === 1 ? '' : 's'} · {fmt(total)} kcal · {fmt(protein)} g protein
          </Button>
        </div>
      }
    >
      <div className="space-y-3 p-4">
        <Segmented value={meal} onChange={setMeal} options={MEALS.map((m) => ({ value: m.id, label: m.label }))} />
        {result.notes && <p className="text-sm text-muted">{result.notes}</p>}
        {!rows && <div className="flex justify-center py-8"><Spinner className="text-muted" /></div>}
        {rows?.length === 0 && <p className="py-6 text-center text-muted">The AI didn't find any food. Try another photo or describe it in words.</p>}
        {rows?.map((r, i) => {
          const n = rowNutrients(r)
          return (
            <Card key={i} className={cx(!r.include && 'opacity-50')}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{r.ai.brand && <span className="text-muted">{r.ai.brand} · </span>}{r.ai.name}</div>
                  <div className="text-xs text-muted">
                    AI: {r.ai.qty} {r.ai.unit} ≈ {fmt(r.ai.grams)} g · {fmt(r.ai.kcal)} kcal{!suggested && ` · ${Math.round(r.ai.confidence * 100)}% sure`}
                  </div>
                </div>
                <button className="text-sm text-accent" onClick={() => update(i, { include: !r.include })}>{r.include ? 'Remove' : 'Add back'}</button>
              </div>

              <div className="mt-3 flex items-center gap-2 text-sm">
                <span className="text-muted">Nutrition from</span>
                <Segmented
                  className="flex-1"
                  value={r.use}
                  onChange={(use) => (use === 'db' && !r.match ? setPicking(i) : update(i, { use }))}
                  options={[{ value: 'db', label: r.match?.source === 'web' ? 'Restaurant' : 'Database' }, { value: 'ai', label: r.ai.given ? 'Your numbers' : 'AI estimate' }]}
                />
              </div>
              {r.use === 'db' && r.match && (
                <button onClick={() => setPicking(i)} className="mt-2 flex w-full items-center gap-2 text-left text-sm">
                  <SourceTag source={r.match.source} />
                  <span className="min-w-0 flex-1 truncate">
                    {r.match.name}
                    {r.remembered && <span className="text-muted"> · your pick last time</span>}
                  </span>
                  <span className="text-accent">Change</span>
                </button>
              )}

              {r.ai.given && r.use === 'ai' && <p className="mt-2 text-xs text-muted">Using the numbers you gave.</p>}
              {r.web?.status === 'loading' && (
                <p className="mt-2 flex items-center gap-2 text-sm text-muted"><Spinner className="size-4" /> Looking up {r.ai.brand}'s listed nutrition…</p>
              )}
              {r.web?.status === 'found' && r.use === 'db' && r.match?.source === 'web' && (
                <p className="mt-1 text-xs text-muted">
                  Listed by {r.web.url ? <a href={r.web.url} target="_blank" rel="noreferrer" className="text-accent">{r.web.source}</a> : r.web.source}
                  {r.web.note && ` · ${r.web.note}`}
                  {!!r.web.estimated?.length && (
                    <span className="block text-carbs">The {new Intl.ListFormat('en').format(r.web.estimated)} shown here {r.web.estimated.length > 1 ? 'are AI estimates' : 'is an AI estimate'}.</span>
                  )}
                  {r.web.country && !/india/i.test(r.web.country) && (
                    <span className="block text-carbs">This is the {r.web.country} menu; the Indian recipe may differ.</span>
                  )}
                </p>
              )}
              {r.web?.status === 'none' && (
                <p className="mt-2 text-xs text-muted">{r.web.reason ?? `No listing found online for this ${r.ai.brand} item.`} Using the AI's estimate.</p>
              )}

              <div className="mt-3 flex items-center gap-3">
                <NumberInput className="h-9 w-20 text-center" value={r.grams} onChange={(g) => update(i, { grams: g ?? 0, edited: true })} />
                <span className="text-sm text-muted">g</span>
                <span className="tabular ml-auto text-sm">
                  <b>{fmt(n.kcal)}</b> kcal · P {fmt(n.protein)} · C {fmt(n.carbs)} · F {fmt(n.fat)}
                </span>
              </div>
              <div className="mt-2">
                <QuickAdjust value={r.grams} onChange={(g) => update(i, { grams: g, edited: true })} grams />
              </div>
              {r.lastGrams != null && r.lastGrams !== r.grams && (
                <button className="mt-2 block text-sm text-accent" onClick={() => update(i, { grams: r.lastGrams!, edited: true })}>
                  Use {r.lastGrams} g, like last time
                </button>
              )}
              <button className="mt-3 flex items-center gap-1.5 text-sm text-accent" onClick={() => setScanning(i)}>
                <IconBarcode /> Scan the pack for exact values
              </button>
            </Card>
          )
        })}
        {result.provider && <p className="text-center text-xs text-muted">{suggested ? 'Suggested' : 'Recognised'} by {providerLabel(result.provider)}</p>}
      </div>
    </Sheet>
  )
}
