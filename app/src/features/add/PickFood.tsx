import { useState } from 'react'
import { IconBarcode } from '../../components/icons'
import { IconButton, Sheet } from '../../components/ui'
import type { Food } from '../../db/db'
import type { Amount } from '../../lib/actions'
import { ScanSheet } from '../scan/ScanFood'
import { SearchPanel } from './SearchPanel'

/** Choose one food: for a match, a swap or an ingredient. `last`: how much of it you had last time. */
export function PickFood({ title, grams, onPick, onClose }: {
  title: string
  /** Swapping one food for another keeps its weight, so the list shows what each food would be at that weight. */
  grams?: number
  onPick: (f: Food, last?: Amount) => void
  onClose: () => void
}) {
  const [scanning, setScanning] = useState(false)
  return (
    <>
      <Sheet title={title} onClose={onClose}>
        <SearchPanel autoFocus grams={grams} onPick={onPick} action={<IconButton label="Scan a barcode" onClick={() => setScanning(true)}><IconBarcode /></IconButton>} />
      </Sheet>
      {scanning && <ScanSheet onFood={(f) => onPick(f)} onClose={() => setScanning(false)} />}
    </>
  )
}
