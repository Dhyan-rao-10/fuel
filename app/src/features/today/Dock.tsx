import { useRef } from 'react'
import { flushSync } from 'react-dom'
import { IconBarcode, IconCamera } from '../../components/icons'
import { IconButton } from '../../components/ui'
import { usePhotoScan } from '../../db/hooks'
import type { AddStart } from '../add/AddSheet'

/** The one box. Always at the bottom of Today, whatever you're about to add. */
export function Dock({ onStart }: { onStart: (s: AddStart) => void }) {
  const camera = useRef<HTMLInputElement>(null)
  const barcode = useRef<HTMLInputElement>(null)
  const photoScan = usePhotoScan()
  const file = (how: 'photo' | 'scan') => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (f) onStart({ how, file: f })
  }
  return (
    <div className="shrink-0 border-t border-line bg-bg px-3 py-2">
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden aria-label="Meal photo" onChange={file('photo')} />
      <input ref={barcode} type="file" accept="image/*" capture="environment" hidden aria-label="Photo of the barcode" onChange={file('scan')} />
      <div className="mx-auto flex max-w-lg items-center gap-1 rounded-full bg-surface p-1">
        {/* Rendered at once, so the box is there to take the keyboard while your tap still counts. */}
        <button className="min-h-11 min-w-0 flex-1 truncate pl-4 text-left text-lg text-muted" onClick={() => flushSync(() => onStart({ how: 'type' }))}>What did you eat?</button>
        <IconButton label="Scan a barcode" className="text-text" onClick={() => (photoScan ? barcode.current?.click() : onStart({ how: 'scan' }))}><IconBarcode /></IconButton>
        <IconButton label="Take a photo" tone="solid" onClick={() => camera.current?.click()}><IconCamera /></IconButton>
      </div>
    </div>
  )
}
