import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IconBarcode, IconCamera, IconClose, IconPhotos, IconSend } from '../../components/icons'
import { Button, ErrorNote, IconButton, PillSelect, Sheet, Skeleton, Spinner } from '../../components/ui'
import { MEALS, type Food, type Meal, type SavedMeal } from '../../db/db'
import { usePhotoScan } from '../../db/hooks'
import { addedTo, logFood, logSavedMeal, undoAdd, type Amount } from '../../lib/actions'
import { aiMealFromPhoto, aiMealFromText, type AiMeal } from '../../lib/api'
import { dayKey, onDay } from '../../lib/dates'
import { loadDraft, saveDraft } from '../../lib/draft'
import { shortName } from '../../lib/names'
import { toast } from '../../lib/toast'
import { AiReview } from '../ai/AiReview'
import { usePhoto } from '../ai/usePhoto'
import { FoodDetail } from '../food/FoodDetail'
import { ScanSheet } from '../scan/ScanFood'
import { FoodList } from './SearchPanel'
import { QuickAdd } from './QuickAdd'

/** How the add screen was opened: typing, or with a photo or barcode already in hand. */
export type AddStart = { how: 'type' } | { how: 'photo'; file: File } | { how: 'scan'; file?: File }

/** One box for everything: say it, type it, photograph it or scan it. Foods you've had show as you type. */
export function AddSheet({ date, meal: initialMeal, start = { how: 'type' }, onAsk, onClose }: {
  date: string
  meal: Meal
  start?: AddStart
  /** Ask the typed text as a question instead. */
  onAsk?: (question: string, meal: Meal) => void
  onClose: () => void
}) {
  const [meal, setMeal] = useState<Meal>(initialMeal)
  const [text, setText] = useState(() => (start.how === 'type' ? loadDraft() : ''))
  // A note on a photo isn't kept: it means nothing without the photo.
  const write = (t: string) => { setText(t); if (start.how === 'type') saveDraft(t) }
  const photo = usePhoto()
  const [scanning, setScanning] = useState<{ file?: File } | null>(start.how === 'scan' ? start : null)
  const [detail, setDetail] = useState<{ food: Food; last?: Amount } | null>(null)
  const [quick, setQuick] = useState(false)
  const [result, setResult] = useState<AiMeal | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState(0)
  const loggingMeal = useRef(false)
  const photoScan = usePhotoScan()

  const box = useRef<HTMLTextAreaElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const library = useRef<HTMLInputElement>(null)
  const barcode = useRef<HTMLInputElement>(null)

  const opened = useRef(false)
  useLayoutEffect(() => {
    // Straight away, not in a later effect: iPhones only bring up the keyboard during your tap.
    if (start.how === 'type') box.current?.focus({ preventScroll: true })
  }, [start.how])
  const { pick } = photo
  useEffect(() => {
    if (opened.current || start.how !== 'photo') return
    opened.current = true
    void pick(start.file)
  }, [start, pick])
  // The box grows with what you type.
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`
  }, [text])

  const putKeyboardAway = () => (document.activeElement as HTMLElement | null)?.blur()
  const label = MEALS.find((m) => m.id === meal)!.label
  const isToday = date === dayKey()
  const addedToast = (what: string, ids: string[]) => {
    setAdded((n) => n + ids.length)
    toast(addedTo(what, meal, date), undoAdd(ids, () => setAdded((n) => n - ids.length)))
  }

  const add = async (food: Food, amount: Amount, ai: boolean) => {
    const e = await logFood(date, meal, food, amount, ai)
    addedToast(shortName(food), [e.id])
  }

  const send = async () => {
    if (busy || (photo.preview ? !photo.image : !text.trim())) return
    putKeyboardAway()
    setBusy(true); setError(null)
    try {
      setResult(photo.image ? await aiMealFromPhoto(photo.image, text.trim() || undefined) : await aiMealFromText(text.trim()))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const file = (then: (f: File) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (f) then(f)
  }
  const usePicture = (f: File) => { setError(null); void photo.pick(f) }
  const action = 'flex min-h-14 w-full items-center gap-3 px-4 text-left active:bg-surface-2'

  return (
    <>
      {start.how !== 'scan' && <Sheet
        title={isToday ? 'Add food' : `Add food ${onDay(date)}`}
        onClose={onClose}
        closeLabel={added ? 'Done' : 'Close'}
        right={added > 0 && <button onClick={onClose} className="min-h-11 px-3 text-lg font-semibold text-accent">Done</button>}
        footer={
          <div className="-mx-1 rounded-[1.6rem] bg-surface p-2">
            <textarea
              ref={box}
              rows={1}
              value={text}
              maxLength={2000}
              disabled={busy}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }}
              enterKeyHint="send"
              aria-label="What did you eat?"
              placeholder={photo.preview ? 'Add amounts if you know them' : 'What did you eat?'}
              className="block w-full resize-none bg-transparent px-3 py-2 outline-none"
            />
            <div className="flex items-center gap-1">
              <PillSelect className="mr-auto bg-bg" label="Meal" value={meal} onChange={setMeal} options={MEALS.map((m) => ({ value: m.id, label: m.label }))} />
              {!photo.preview && <IconButton label="Scan a barcode" disabled={busy} onClick={() => { putKeyboardAway(); if (photoScan) barcode.current?.click(); else setScanning({}) }}><IconBarcode /></IconButton>}
              <IconButton label="Take a photo" disabled={busy} onClick={() => camera.current?.click()}><IconCamera /></IconButton>
              {photo.preview ? (
                <Button className="min-h-11 rounded-full px-5 text-base" disabled={busy || !photo.image} onClick={() => void send()}>{busy ? <Spinner /> : 'Work it out'}</Button>
              ) : <IconButton label="Work out the calories" tone="solid" disabled={busy || !text.trim()} onClick={() => void send()}>
                {busy ? <Spinner /> : <IconSend />}
              </IconButton>}
            </div>
          </div>
        }
      >
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Meal photo" onChange={file(usePicture)} />
        <input ref={library} type="file" accept="image/*" hidden aria-label="Photo from your library" onChange={file(usePicture)} />
        <input ref={barcode} type="file" accept="image/*" capture="environment" hidden aria-label="Photo of the barcode" onChange={file((f) => setScanning({ file: f }))} />
        <div className="px-4 pb-4">
          {(error ?? photo.error) && <div className="pt-3"><ErrorNote>{error ?? photo.error}</ErrorNote></div>}
          {busy ? (
            <div role="status">
              <p className="pt-4 text-muted">Working out what's in it…</p>
              <Skeleton rows={4} />
            </div>
          ) : photo.preview ? (
            <div className="relative mt-2">
              <img src={photo.preview} alt="Your meal" className="max-h-[55vh] w-full rounded-2xl object-cover" />
              <button aria-label="Remove the photo" onClick={photo.reset} className="absolute top-1 right-1 flex size-11 items-center justify-center text-white"><span className="flex size-8 items-center justify-center rounded-full bg-black/60"><IconClose /></span></button>
            </div>
          ) : (
            <FoodList
              q={text}
              meal={meal}
              onPick={(food, last) => { putKeyboardAway(); setDetail({ food, last }) }}
              onAgain={async ({ food, amount, ai }) => { await add(food, amount, ai); if (text) write('') }}
              onLogMeal={async (m: SavedMeal) => {
                if (loggingMeal.current) return
                loggingMeal.current = true
                try {
                  addedToast(m.name, await logSavedMeal(m, date, meal))
                } finally { setTimeout(() => (loggingMeal.current = false), 500) }
              }}
              after={
                <div className={text ? 'divide-y divide-line overflow-hidden rounded-2xl bg-surface' : 'mt-5 divide-y divide-line overflow-hidden rounded-2xl bg-surface'}>
                  {text.trim() ? (
                    <>
                      <button className={action} onClick={() => void send()}><span className="text-accent"><IconSend /></span> Let the AI work it out</button>
                      {onAsk && <button className={action} onClick={() => { const q = text.trim(); write(''); onAsk(q, meal) }}><span className="w-6 text-center font-semibold text-accent">?</span> Ask this as a question</button>}
                    </>
                  ) : (
                    <>
                      <button className={action} onClick={() => library.current?.click()}><span className="text-accent"><IconPhotos /></span> Choose from Photos</button>
                      <button className={action} onClick={() => setQuick(true)}><span className="w-6 text-center text-sm font-semibold text-accent">123</span> Enter calories</button>
                    </>
                  )}
                </div>
              }
            />
          )}
        </div>
      </Sheet>}

      {scanning && !detail && (
        <ScanSheet
          photo={scanning.file}
          onClose={() => (start.how === 'scan' ? onClose() : setScanning(null))}
          onFood={(food) => { setScanning(null); setDetail({ food }) }}
        />
      )}
      {quick && <QuickAdd onClose={() => setQuick(false)} onAdd={async (food) => { await add(food, { grams: 100, qty: 1, portionLabel: 'quick add' }, false); setQuick(false) }} />}
      {detail && (
        <FoodDetail
          food={detail.food}
          initial={detail.last}
          day={{ date }}
          meal={meal}
          onMealChange={setMeal}
          submitLabel={`Add to ${label.toLowerCase()}`}
          onClose={() => (start.how === 'scan' ? onClose() : setDetail(null))}
          onSubmit={async (a) => {
            await add(detail.food, a, detail.food.source === 'ai')
            setDetail(null)
            if (text) write('')
            if (start.how === 'scan') onClose() // that was the whole job
          }}
        />
      )}
      {result && (
        <AiReview
          result={result}
          date={date}
          meal={meal}
          onClose={() => setResult(null)}
          onDone={() => {
            write(''); photo.reset()
            onClose()
          }}
        />
      )}
    </>
  )
}

