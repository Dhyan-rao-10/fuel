import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconSend } from '../../components/icons'
import { Button, ErrorNote, IconButton, PillSelect, Segmented, Sheet, Skeleton } from '../../components/ui'
import { MEALS, setSetting, SETTING, type LogEntry, type Meal } from '../../db/db'
import { useSetting } from '../../db/hooks'
import { aiSuggest, type AiItem, type Suggestions } from '../../lib/api'
import { fmt } from '../../lib/nutrients'
import { amountText, answerSummary, dayContext, usualFoods, type AmountUnit } from '../../lib/suggest'
import type { Targets } from '../../lib/tdee'
import { toast } from '../../lib/toast'
import { AiReview } from '../ai/AiReview'

interface Turn { question: string; answer: Suggestions }

const sum = (items: AiItem[], k: 'kcal' | 'protein') => items.reduce((s, i) => s + i[k], 0)

/** Ask what to eat. The AI knows today's log, what's left and your usual foods; any idea can be added. */
export function SuggestSheet({ date, meal: initialMeal, question: first, entries, targets, onClose }: {
  date: string
  meal: Meal
  /** Asked as soon as it opens. */
  question?: string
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
  const box = useRef<HTMLInputElement>(null)
  const label = MEALS.find((m) => m.id === meal)!.label.toLowerCase()

  const ask = useCallback(async (q: string, before: Turn[]) => {
    const question = q.trim()
    if (!question) return
    setAsking(question); setError(null); setText('')
    ;(document.activeElement as HTMLElement | null)?.blur() // puts the keyboard away so the answer is visible
    try {
      const context = dayContext({ entries, targets, meal, usual: await usualFoods(date) })
      const answer = await aiSuggest(question, context, before.slice(-3).map((t) => ({ question: t.question, answer: answerSummary(t.answer) })))
      setTurns([...before, { question, answer }])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setText(question)
    } finally {
      setAsking(null)
    }
  }, [date, entries, meal, targets])

  const started = useRef(false)
  useLayoutEffect(() => { if (!first) box.current?.focus({ preventScroll: true }) }, [first])
  useEffect(() => {
    if (!first || started.current) return
    started.current = true
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void ask(first, [])
  }, [first, ask])

  return (
    <>
      <Sheet
        title="Ask AI"
        onClose={onClose}
        right={<PillSelect label="Meal" value={meal} onChange={setMeal} options={MEALS.map((m) => ({ value: m.id, label: m.label }))} />}
      >
        <div className="px-4 pb-4">
          <form className="sticky top-0 z-10 bg-bg pt-1 pb-3" onSubmit={(e) => { e.preventDefault(); if (!asking) void ask(text, turns) }}>
            <div className="flex items-center rounded-full bg-surface p-1">
              <input
                ref={box}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={500}
                enterKeyHint="send"
                aria-label="Your question"
                placeholder={turns.length ? 'Ask a follow-up' : 'Ask anything about food'}
                className="min-h-11 min-w-0 flex-1 bg-transparent pl-4 outline-none"
              />
              <IconButton type="submit" label="Ask" tone="solid" disabled={!text.trim() || !!asking}><IconSend /></IconButton>
            </div>
          </form>
          {error && <ErrorNote>{error}</ErrorNote>}
          {!turns.length && !asking && !error && (
            <p className="px-1 text-sm text-muted">It knows what you've eaten today, what's left, and your usual foods.</p>
          )}
          {asking && (
            <div role="status">
              <Question>{asking}</Question>
              <p className="pt-4 text-muted">Looking at your day…</p>
              <Skeleton />
            </div>
          )}

          {/* Newest first, right under the text box. */}
          {turns.map((t, i) => (
            <article key={i} className="pb-8">
              <Question>{t.question}</Question>
              {t.answer.reply && <p className="pt-3">{t.answer.reply}</p>}
              {i === turns.length - 1 && t.answer.ideas.length > 0 && (
                <Segmented
                  className="mt-4"
                  value={unit}
                  onChange={(u) => void setSetting(SETTING.amountUnit, u)}
                  options={[{ value: 'g', label: 'Grams' }, { value: 'serving', label: 'Servings' }]}
                />
              )}
              {t.answer.ideas.map((idea, j) => (
                <section key={j} className="mt-3 rounded-2xl bg-surface p-4">
                  <h3 className="text-lg font-semibold">{idea.title}</h3>
                  {idea.why && <p className="text-sm text-muted">{idea.why}</p>}
                  <ul className="mt-3 space-y-1.5">
                    {idea.items.map((x, k) => (
                      <li key={k} className="flex gap-3">
                        <span className="min-w-0 flex-1">{x.name} <span className="text-sm whitespace-nowrap text-muted">{amountText(x, unit)}</span></span>
                        <span className="tabular text-muted">{fmt(x.kcal)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="tabular text-sm"><b className="text-base">{fmt(sum(idea.items, 'kcal'))}</b> kcal · {fmt(sum(idea.items, 'protein'))} g protein</span>
                    <Button className="min-h-11 rounded-full text-base" onClick={() => setPicked({ items: idea.items, provider: t.answer.provider })}>Add to {label}</Button>
                  </div>
                </section>
              ))}
              {t.answer.ideas.length > 0 && <p className="pt-2 text-center text-xs text-muted">Calories are estimates until you add them.</p>}
            </article>
          )).reverse()}
        </div>
      </Sheet>
      {picked && (
        <AiReview
          suggested
          result={picked}
          date={date}
          meal={meal}
          onClose={() => setPicked(null)}
          onDone={(n, to) => { toast(`Added ${n} food${n === 1 ? '' : 's'} to ${MEALS.find((m) => m.id === to)!.label.toLowerCase()}`); onClose() }}
        />
      )}
    </>
  )
}

function Question({ children }: { children: React.ReactNode }) {
  return <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-accent-soft px-4 py-2.5">{children}</p>
}
