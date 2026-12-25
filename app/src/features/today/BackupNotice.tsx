import { useEffect, useState } from 'react'
import { Spinner } from '../../components/ui'
import { getSyncState, onSyncState, syncNow, type SyncState } from '../../lib/sync'

/** Only appears when the backup has been failing for over a day; otherwise it's easy to never notice. */
export function BackupNotice() {
  const [state, setState] = useState<(SyncState & { overdue: boolean }) | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const show = (s: SyncState) => setState({ ...s, overdue: !!s.lastError && Date.now() - (s.lastSyncAt ?? 0) > 86_400_000 })
    void getSyncState().then(show)
    return onSyncState(show)
  }, [])
  if (!state?.overdue) return null
  const since = state.lastSyncAt && new Date(state.lastSyncAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  return (
    <div className="mt-3 flex items-center gap-3 rounded-2xl bg-warn-soft py-2 pr-2 pl-4">
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-semibold text-warn">{since ? `Not backed up since ${since}` : 'Not backed up yet'}</div>
        <div className="line-clamp-2 text-xs">Your log is safe on this phone. {state.lastError}</div>
      </div>
      <button className="min-h-11 shrink-0 px-3 font-semibold text-accent" disabled={busy} onClick={async () => { setBusy(true); await syncNow(); setBusy(false) }}>
        {busy ? <Spinner /> : 'Try now'}
      </button>
    </div>
  )
}
