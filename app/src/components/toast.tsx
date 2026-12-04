import { useSyncExternalStore } from 'react'
import { currentToast, subscribeToast } from '../lib/toast'

export function Toaster() {
  const msg = useSyncExternalStore(subscribeToast, currentToast)
  if (!msg) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4">
      <div className="rounded-full bg-text px-4 py-2 text-sm text-bg shadow-lg">{msg}</div>
    </div>
  )
}
