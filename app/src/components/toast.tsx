import { useSyncExternalStore } from 'react'
import { currentToast, subscribeToast } from '../lib/toast'

export function Toaster() {
  const msg = useSyncExternalStore(subscribeToast, currentToast)
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+0.5rem)] z-50 flex justify-center px-4">
      {msg && (
        <div key={msg.text} className="anim-rise flex min-h-12 max-w-full items-center gap-1 rounded-full bg-text pl-5 text-sm text-bg shadow-lg">
          <span className="line-clamp-2 py-2 pr-4">{msg.text}</span>
          {msg.action && <button className="pointer-events-auto min-h-12 shrink-0 rounded-full pr-5 pl-2 font-semibold" onClick={msg.action.run}>{msg.action.label}</button>}
        </div>
      )}
    </div>
  )
}
