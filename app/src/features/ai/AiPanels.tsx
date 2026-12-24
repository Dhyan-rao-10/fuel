import { useRef, useState } from 'react'
import { IconCamera } from '../../components/icons'
import { Button, ErrorNote, Input, Spinner } from '../../components/ui'
import { aiMealFromPhoto, aiMealFromText, aiReadLabel, prepareImage, type AiLabel, type AiMeal } from '../../lib/api'
import type { usePhoto } from './usePhoto'

function PhotoButtons({ onFile, label }: { onFile: (f: File | undefined) => void; label: string }) {
  const camera = useRef<HTMLInputElement>(null)
  const library = useRef<HTMLInputElement>(null)
  return (
    <div className="space-y-2">
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      <input ref={library} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
      <Button className="h-14 w-full text-base" onClick={() => camera.current?.click()}><IconCamera /> {label}</Button>
      <Button variant="secondary" className="w-full" onClick={() => library.current?.click()}>Choose from Photos</Button>
    </div>
  )
}

export function PhotoPanel({ photo, onResult }: { photo: ReturnType<typeof usePhoto>; onResult: (r: AiMeal) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const analyze = async () => {
    if (!photo.image) return
    setBusy(true); setError(null)
    try {
      onResult(await aiMealFromPhoto(photo.image, photo.note.trim() || undefined))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4 p-4">
      {photo.preview ? (
        <>
          <img src={photo.preview} alt="Your meal" className="max-h-80 w-full rounded-2xl object-cover" />
          <Input value={photo.note} onChange={(e) => photo.setNote(e.target.value)} placeholder="Optional: weights you know, e.g. 260 g rice, 90 g paneer" />
          {error && <ErrorNote>{error}</ErrorNote>}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={photo.reset} disabled={busy}>Retake</Button>
            <Button className="flex-1" onClick={() => analyze()} disabled={busy || !photo.image}>
              {busy ? <><Spinner /> Looking at your plate…</> : 'Estimate calories'}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">
            Take a photo from above with the whole plate in view. Hints like "1 katori dal" or "fried in oil" make estimates much better.
          </p>
          {photo.error && <ErrorNote>{photo.error}</ErrorNote>}
          <PhotoButtons onFile={(f) => void photo.pick(f)} label="Take a photo" />
        </>
      )}
    </div>
  )
}

export function DescribePanel({ text, onText, onResult }: { text: string; onText: (t: string) => void; onResult: (r: AiMeal) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const analyze = async () => {
    if (!text.trim()) return
    setBusy(true); setError(null)
    try {
      onResult(await aiMealFromText(text.trim()))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-4 p-4">
      <p className="text-sm text-muted">
        Type or dictate (tap the mic on the iPhone keyboard) what you ate, with amounts if you know them.
      </p>
      <textarea
        value={text}
        onChange={(e) => onText(e.target.value)}
        rows={5}
        maxLength={2000}
        aria-label="What you ate"
        className="w-full rounded-xl border border-line bg-bg p-3 outline-none focus:border-accent"
        placeholder="2 rotis, 1 katori toor dal, paneer bhurji with 100 g paneer, a glass of buttermilk"
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      <Button className="w-full" onClick={() => analyze()} disabled={busy || !text.trim()}>
        {busy ? <><Spinner /> Working it out…</> : 'Estimate calories'}
      </Button>
    </div>
  )
}

/** Photograph a nutrition label; the AI reads the table into a food you can save. */
export function LabelPanel({ onResult, barcode }: { onResult: (r: AiLabel) => void; barcode?: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (file: File | undefined) => {
    if (!file) return
    setBusy(true); setError(null)
    try {
      onResult(await aiReadLabel(await prepareImage(file, 1600)))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-4 p-4">
      <p className="text-sm text-muted">
        {barcode ? `Barcode ${barcode} isn't in the database yet. ` : ''}
        Take a clear, straight photo of the nutrition table on the pack. You'll be able to check the numbers before saving.
      </p>
      {error && <ErrorNote>{error}</ErrorNote>}
      {busy ? (
        <div className="flex items-center justify-center gap-2 py-6 text-muted"><Spinner /> Reading the label…</div>
      ) : (
        <PhotoButtons onFile={(f) => void run(f)} label="Photograph the label" />
      )}
    </div>
  )
}
