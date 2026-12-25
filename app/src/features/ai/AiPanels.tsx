import { useRef, useState } from 'react'
import { IconCamera } from '../../components/icons'
import { Button, ErrorNote, Spinner } from '../../components/ui'
import { aiReadLabel, prepareImage, type AiLabel } from '../../lib/api'

/** Photograph a nutrition label; the AI reads the table into a food you can check and save. */
export function LabelPanel({ onResult }: { onResult: (r: AiLabel) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const camera = useRef<HTMLInputElement>(null)
  const library = useRef<HTMLInputElement>(null)
  const run = async (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = ''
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
  if (busy) return <div role="status" className="flex items-center justify-center gap-2 py-16 text-muted"><Spinner /> Reading the label…</div>
  return (
    <div className="space-y-3">
      <p>Take a straight, sharp photo of the nutrition table.</p>
      {error && <ErrorNote>{error}</ErrorNote>}
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void run(e.target)} />
      <input ref={library} type="file" accept="image/*" hidden onChange={(e) => void run(e.target)} />
      <Button className="w-full" onClick={() => camera.current?.click()}><IconCamera /> Take a photo</Button>
      <Button variant="secondary" className="w-full" onClick={() => library.current?.click()}>Choose from Photos</Button>
    </div>
  )
}
