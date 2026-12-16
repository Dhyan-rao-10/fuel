import { useEffect, useRef, useState } from 'react'
import { Button, Card, ErrorNote, Input, Segmented, Sheet, Spinner } from '../../components/ui'
import { MEALS, type LogEntry, type Meal } from '../../db/db'
import { aiSuggest, providerLabel, type AiItem, type Suggestions } from '../../lib/api'
import { fmt } from '../../lib/nutrients'
import { answerSummary, dayContext, starters, usualFoods } from '../../lib/suggest'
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
  const latest = useRef<HTMLDivElement>(null)

  useEffect(() => { latest.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [turns.length, asking])

  const ask = async (q: string) => {
    const question = q.trim()
    if (!question || asking) return
    setAsking(question); setError(null); setText('')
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
    <Sheet
      title="Ask what to eat"
      onClose={onClose}
      footer={
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(text) }}>
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
            enterKeyHint="send"
            aria-label="Your question"
            placeholder={turns.length ? 'e.g. something without eggs' : 'e.g. 350 more calories for breakfast'}
          />
          <Button type="submit" className="shrink-0" disabled={!text.trim() || !!asking}>Ask</Button>
        </form>
      }
    >
      <div className="space-y-4 p-4">
        <Segmented value={meal} onChange={setMeal} options={MEALS.map((m) => ({ value: m.id, label: m.label }))} />
        {!turns.length && !asking && (
          <>
            <p className="text-sm text-muted">Ideas take into account what you've logged today, your targets and the foods you usually eat.</p>
            <div className="grid grid-cols-2 gap-2">
              {starters(meal).map((s) => (
                <Button key={s.label} variant="secondary" onClick={() => ask(s.question)}>{s.label}</Button>
              ))}
            </div>
          </>
        )}

        {turns.map((t, i) => (
          <div key={i} ref={!asking && i === turns.length - 1 ? latest : undefined} className="scroll-mt-4 space-y-3">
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
                      <span className="min-w-0 flex-1">{x.name} <span className="text-muted">· {x.qty} {x.unit}</span></span>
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
        ))}

        {asking && (
          <div ref={latest} className="scroll-mt-4 space-y-3">
            <Question>{asking}</Question>
            <p className="flex items-center gap-2 text-muted"><Spinner /> Looking at your day…</p>
          </div>
        )}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    </Sheet>
  )
}

function Question({ children }: { children: React.ReactNode }) {
  return <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-accent-soft px-3 py-2">{children}</p>
}
