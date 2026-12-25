import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { IconCamera } from '../../components/icons'
import { Button, ErrorNote, Group, Input, Sheet, Spinner } from '../../components/ui'
import { setSetting, SETTING, type Food } from '../../db/db'
import { useSetting } from '../../db/hooks'
import { lookupBarcode } from '../../lib/openFoodFacts'
import { LabelPanel } from '../ai/AiPanels'
import { CustomFoodEditor, type FoodDraft } from '../food/CustomFoodEditor'

// The barcode decoder (zxing, ~1 MB of WebAssembly) loads only when you scan.
const Scanner = lazy(() => import('./Scanner').then((m) => ({ default: m.Scanner })))

type Step =
  | { step: 'camera' }
  | { step: 'busy'; text: string }
  | { step: 'unread' }
  | { step: 'missing'; code: string; offline: boolean }
  | { step: 'label'; code: string }

const Waiting = ({ children }: { children: ReactNode }) => (
  <div className="flex aspect-square items-center justify-center gap-2 rounded-2xl bg-surface text-muted" role="status"><Spinner /> {children}</div>
)

/** Barcode to food: scan, look it up, and if it's unknown save it from its label. */
export function ScanSheet({ onFood, onClose, photo }: {
  onFood: (f: Food) => void
  onClose: () => void
  /** A photo of the barcode, already taken. */
  photo?: File
}) {
  const byPhoto = useSetting<boolean>(SETTING.photoScan)
  const [scan, setScan] = useState<Step>(photo ? { step: 'busy', text: 'Reading the barcode…' } : { step: 'camera' })
  const [draft, setDraft] = useState<FoodDraft | null>(null)
  const [manual, setManual] = useState('')
  const camera = useRef<HTMLInputElement>(null)

  const onCode = useCallback(async (code: string) => {
    setScan({ step: 'busy', text: 'Looking it up…' })
    const r = await lookupBarcode(code)
    if (r.status === 'found') onFood(r.food)
    else setScan({ step: 'missing', code, offline: r.status === 'offline' })
  }, [onFood])

  const read = useCallback(async (file: File) => {
    setScan({ step: 'busy', text: 'Reading the barcode…' })
    const code = await import('./decode').then((m) => m.readBarcode(file)).catch(() => undefined)
    if (code) await onCode(code)
    else setScan({ step: 'unread' })
  }, [onCode])

  const first = useRef(photo)
  useEffect(() => {
    const file = first.current
    first.current = undefined
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (file) void read(file)
  }, [read])

  const takePhoto = () => camera.current?.click()
  const typed = manual.replace(/\D/g, '')
  const typeIt = (
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (typed) void onCode(typed) }}>
      <Input inputMode="numeric" placeholder="Or type the number" aria-label="Barcode number" value={manual} onChange={(e) => setManual(e.target.value)} />
      {typed && <Button type="submit" className="shrink-0">Find</Button>}
    </form>
  )

  return (
    <>
      <Sheet title={scan.step === 'label' ? 'Read the label' : 'Scan a barcode'} onClose={onClose}>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Photo of the barcode" onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void read(f)
        }} />
        <div className="space-y-4 px-4 pt-1 pb-4">
          {scan.step === 'busy' && <Waiting>{scan.text}</Waiting>}

          {scan.step === 'camera' && (byPhoto === false || byPhoto === null) && (
            <>
              <Suspense fallback={<Waiting>Starting the camera…</Waiting>}><Scanner onCode={onCode} /></Suspense>
              {typeIt}
              <Group note="iPhones ask to use the camera each time Fuel is opened. A photo never asks. You can change this in Settings.">
                <button className="flex min-h-14 w-full items-center gap-3 px-4 text-left active:bg-surface-2" onClick={() => { void setSetting(SETTING.photoScan, true); takePhoto() }}>
                  <span className="text-accent"><IconCamera /></span> Always scan with a photo instead
                </button>
              </Group>
            </>
          )}

          {(scan.step === 'unread' || (scan.step === 'camera' && byPhoto)) && (
            <>
              {scan.step === 'unread' && <ErrorNote>No barcode found in that photo. Fill the picture with the barcode and hold still.</ErrorNote>}
              <Button className="w-full" onClick={takePhoto}><IconCamera /> {scan.step === 'unread' ? 'Try again' : 'Take a photo'}</Button>
              {typeIt}
              <Button variant="ghost" className="w-full" onClick={() => { void setSetting(SETTING.photoScan, false); setScan({ step: 'camera' }) }}>Use the live camera</Button>
            </>
          )}

          {scan.step === 'missing' && (
            <>
              <p className="py-2">{scan.offline ? "You're offline, so this barcode can't be looked up." : "This one isn't listed yet. Add it once and it'll scan next time."}</p>
              {!scan.offline && <Button className="w-full" onClick={() => setScan({ step: 'label', code: scan.code })}><IconCamera /> Photograph the label</Button>}
              <Button variant="secondary" className="w-full" onClick={() => setDraft({ barcode: scan.code })}>Type the label</Button>
              <Button variant="ghost" className="w-full" onClick={() => { setScan({ step: 'camera' }); if (byPhoto) takePhoto() }}>Scan again</Button>
            </>
          )}

          {scan.step === 'label' && (
            <LabelPanel onResult={(l) => setDraft({ name: l.name, brand: l.brand, barcode: scan.code, servingGrams: l.servingGrams, per100: l.per100, source: 'label' })} />
          )}
        </div>
      </Sheet>
      {draft && <CustomFoodEditor draft={draft} title="Check the label" onClose={() => setDraft(null)} onSaved={onFood} />}
    </>
  )
}
