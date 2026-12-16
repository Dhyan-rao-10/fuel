import { useRef, useState } from 'react'
import { Button, Card, ErrorNote, Input, Segmented, Sheet, Spinner } from '../../components/ui'
import { MEALS, setSetting, SETTING, type LogEntry, type Meal } from '../../db/db'
import { useSetting } from '../../db/hooks'
import { aiSuggest, providerLabel, type AiItem, type Suggestions } from '../../lib/api'
import { fmt } from '../../lib/nutrients'
import { amountText, answerSummary, dayContext, usualFoods, type AmountUnit } from '../../lib/suggest'
import type { Targets } from '../../lib/tdee'
import { toast } from '../../lib/toast'
import { AiReview } from '../ai/AiReview'

interface Turn { question: string; answer: Suggestions }

const sum = (items: AiItem[], k: 'kcal' | 'protein') => items.reduce((s, i) => s + i[k], 0)

/** Ask for meal ideas that fit what you've eaten today; any idea can be checked and logged. */
export function SuggestSheet({ date, meal: initialMeal, entries, targets, onClose }: {
  date: string
  meal: Meal
  entries: LogEntry[]
  targets?: Targets
  onClose: () => void
}) {
  const [meal, setMeal] = useState(initialMeal)
  const [text, setText] = useState('')
  const [turns, setTurns] = useState<Turn[]>([])
  const [asking, setAsking] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState<{ items: AiItem[]; provider?: string } | null>(null)
  const unit = useSetting<AmountUnit>(SETTING.amountUnit) ?? 'g'
  const top = useRef<HTMLDivElement>(null)

  const ask = async (q: string) => {
    const question = q.trim()
    if (!question || asking) return
    setAsking(question); setError(null); setText('')
    ;(document.activeElement as HTMLElement | null)?.blur() // puts the keyboard away so the answer is visible
    top.current?.scrollIntoView({ block: 'start' })
    try {
      const context = dayContext({ entries, targets, meal, usual: await usualFoods(date) })
      const answer = await aiSuggest(question, context, turns.slice(-3).map((t) => ({ question: t.question, answer: answerSummary(t.answer) })))
      setTurns((ts) => [...ts, { question, answer }])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setText(question)
    } finally {
      setAsking(null)
    }
  }

  if (picked) {
    return (
      <AiReview
        suggested
        result={picked}
        date={date}
        meal={meal}
        onClose={() => setPicked(null)}
        onDone={(n) => { toast(`Added ${n} item${n === 1 ? '' : 's'}`); onClose() }}
      />
    )
  }

  return (
    <Sheet title="Ask AI" onClose={onClose}>
      <div ref={top} className="space-y-4 p-4">
        <Segmented value={meal} onChange={setMeal} options={MEALS.map((m) => ({ value: m.id, label: m.label }))} />
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(text) }}>
          <Input
            autoFocus={!turns.length}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
            enterKeyHint="send"
            aria-label="Your question"
            placeholder={turns.length ? 'Ask a follow-up' : 'What are you looking for?'}
          />
          <Button type="submit" className="shrink-0" disabled={!text.trim() || !!asking}>Ask</Button>
        </form>
        {error && <ErrorNote>{error}</ErrorNote>}
        {!turns.length && !asking && (
          <p className="text-sm text-muted">Ask anything about what to eat, in your own words. Ideas take into account what you've logged today, your targets and the foods you usually eat.</p>
        )}
        {asking && (
          <div className="space-y-3">
            <Question>{asking}</Question>
            <p className="flex items-center gap-2 text-muted"><Spinner /> Looking at your day…</p>
          </div>
        )}

        {turns.some((t) => t.answer.ideas.length > 0) && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-muted">Show amounts in</span>
            <Segmented
              className="w-48"
              value={unit}
              onChange={(u) => void setSetting(SETTING.amountUnit, u)}
              options={[{ value: 'g', label: 'Grams' }, { value: 'serving', label: 'Servings' }]}
            />
          </div>
        )}

        {/* Newest first, right under the text box. */}
        {turns.map((t, i) => (
          <div key={i} className="space-y-3">
            <Question>{t.question}</Question>
            {t.answer.reply && <p>{t.answer.reply}</p>}
            {t.answer.ideas.map((idea, j) => (
              <Card key={j}>
                <div className="flex items-baseline gap-3">
                  <h3 className="min-w-0 flex-1 font-semibold">{idea.title}</h3>
                  <span className="tabular shrink-0 text-sm"><b>{fmt(sum(idea.items, 'kcal'))}</b> kcal · {fmt(sum(idea.items, 'protein'))} g protein</span>
                </div>
                {idea.why && <p className="mt-0.5 text-sm text-muted">{idea.why}</p>}
                <ul className="mt-2 space-y-1 text-sm">
                  {idea.items.map((x, k) => (
                    <li key={k} className="flex gap-3">
                      <span className="min-w-0 flex-1">{x.name} <span className="text-muted">· {amountText(x, unit)}</span></span>
                      <span className="tabular text-muted">{fmt(x.kcal)}</span>
                    </li>
                  ))}
                </ul>
                <Button variant="secondary" className="mt-3 w-full" onClick={() => setPicked({ items: idea.items, provider: t.answer.provider })}>
                  Add to {MEALS.find((m) => m.id === meal)!.label.toLowerCase()}
                </Button>
              </Card>
            ))}
            {t.answer.provider && <p className="text-center text-xs text-muted">Suggested by {providerLabel(t.answer.provider)} · calories are estimates</p>}
          </div>
        )).reverse()}
      </div>
    </Sheet>
  )
}

function Question({ children }: { children: React.ReactNode }) {
  return <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-accent-soft px-3 py-2">{children}</p>
}
