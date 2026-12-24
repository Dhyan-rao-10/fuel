import { useEffect, useState } from 'react'
import { Button, Spinner } from '../../components/ui'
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
    <div className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3">
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-medium text-warn">{since ? `Not backed up since ${since}` : 'Not backed up yet'}</div>
        <div className="line-clamp-2 text-xs text-muted">Your log is safe on this phone. {state.lastError}</div>
      </div>
      <Button variant="ghost" className="h-9 px-2" disabled={busy} onClick={async () => { setBusy(true); await syncNow(); setBusy(false) }}>
        {busy ? <Spinner /> : 'Try now'}
      </Button>
    </div>
  )
}
