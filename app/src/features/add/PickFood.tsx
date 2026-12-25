import { useState } from 'react'
import { IconBarcode } from '../../components/icons'
import { IconButton, Sheet } from '../../components/ui'
import type { Food } from '../../db/db'
import type { Amount } from '../../lib/actions'
import { ScanSheet } from '../scan/ScanFood'
import { SearchPanel } from './SearchPanel'

/** Choose one food: for a match, a swap or an ingredient. `last`: how much of it you had last time. */
export function PickFood({ title, onPick, onClose }: { title: string; onPick: (f: Food, last?: Amount) => void; onClose: () => void }) {
  const [scanning, setScanning] = useState(false)
  return (
    <>
      <Sheet title={title} onClose={onClose}>
        <SearchPanel autoFocus onPick={onPick} action={<IconButton label="Scan a barcode" onClick={() => setScanning(true)}><IconBarcode /></IconButton>} />
      </Sheet>
      {scanning && <ScanSheet onFood={(f) => onPick(f)} onClose={() => setScanning(false)} />}
    </>
  )
}
