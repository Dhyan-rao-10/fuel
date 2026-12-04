import { useSyncExternalStore } from 'react'

let message: string | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const subs = new Set<() => void>()

export function toast(msg: string) {
  message = msg
  subs.forEach((f) => f())
  clearTimeout(timer)
  timer = setTimeout(() => {
    message = null
    subs.forEach((f) => f())
  }, 2200)
}

export function Toaster() {
  const msg = useSyncExternalStore(
    (cb) => { subs.add(cb); return () => subs.delete(cb) },
    () => message,
  )
  if (!msg) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4">
      <div className="rounded-full bg-text px-4 py-2 text-sm text-bg shadow-lg">{msg}</div>
    </div>
  )
}
