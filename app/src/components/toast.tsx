import { useSyncExternalStore } from 'react'
import { currentToast, subscribeToast } from '../lib/toast'

export function Toaster() {
  const msg = useSyncExternalStore(subscribeToast, currentToast)
  if (!msg) return null
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4">
      <div className="flex max-w-full items-center gap-3 rounded-full bg-text px-4 py-2 text-sm text-bg shadow-lg">
        <span className="truncate">{msg.text}</span>
        {msg.action && <button className="pointer-events-auto -my-2 -mr-2 shrink-0 px-2 py-2.5 font-semibold" onClick={msg.action.run}>{msg.action.label}</button>}
      </div>
    </div>
  )
}
