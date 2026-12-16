import { lazy, Suspense, useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button, Sheet, Spinner } from '../../components/ui'
import type { Food } from '../../db/db'
import { lookupBarcode } from '../../lib/openFoodFacts'
import { LabelPanel } from '../ai/AiPanels'
import { CustomFoodEditor, type FoodDraft } from '../food/CustomFoodEditor'

// The barcode decoder (zxing, ~1 MB of WebAssembly) loads only when you open the scanner.
const Scanner = lazy(() => import('./Scanner').then((m) => ({ default: m.Scanner })))

type ScanState =
  | { step: 'camera' }
  | { step: 'looking'; code: string }
  | { step: 'missing'; code: string; offline: boolean }
  | { step: 'label'; code: string }

/** Barcode to food: scan, look it up, and if it's unknown save it from its label. */
export function ScanFood({ onFood }: { onFood: (f: Food) => void }) {
  const [scan, setScan] = useState<ScanState>({ step: 'camera' })
  const [draft, setDraft] = useState<FoodDraft | null>(null)

  const onCode = useCallback(async (code: string) => {
    setScan({ step: 'looking', code })
    const r = await lookupBarcode(code)
    if (r.status === 'found') onFood(r.food)
    else setScan({ step: 'missing', code, offline: r.status === 'offline' })
  }, [onFood])

  // Its own full screen, above whichever sheet the scanner is in.
  if (draft) return createPortal(<CustomFoodEditor draft={draft} title="Check the label" onClose={() => setDraft(null)} onSaved={onFood} />, document.body)

  switch (scan.step) {
    case 'camera': return (
      <Suspense fallback={<div className="flex justify-center py-16"><Spinner className="text-muted" /></div>}>
        <Scanner onCode={onCode} />
      </Suspense>
    )
    case 'looking': return (
      <div className="flex items-center justify-center gap-2 py-16 text-muted"><Spinner /> Looking up {scan.code}…</div>
    )
    case 'missing': return (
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
    )
    case 'label': return (
      <LabelPanel
        barcode={scan.code}
        onResult={(l) => setDraft({ name: l.name, brand: l.brand, barcode: scan.code, servingGrams: l.servingGrams, per100: l.per100, source: 'label' })}
      />
    )
  }
}

/** The scanner as its own screen, to swap a food for the exact product in your hand. */
export function ScanSheet({ onFood, onClose }: { onFood: (f: Food) => void; onClose: () => void }) {
  return <Sheet title="Scan the pack" onClose={onClose}><ScanFood onFood={onFood} /></Sheet>
}
