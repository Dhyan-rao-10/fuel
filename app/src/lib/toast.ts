export interface ToastMessage {
  text: string
  /** A button on the toast, e.g. Undo. */
  action?: { label: string; run: () => void }
}

let message: ToastMessage | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const subs = new Set<() => void>()

function show(next: ToastMessage | null) {
  message = next
  subs.forEach((f) => f())
}

/** Shows a short message at the bottom of the screen (rendered by <Toaster />). Stays longer when it has a button. */
export function toast(text: string, action?: ToastMessage['action']) {
  clearTimeout(timer)
  show({ text, action: action && { label: action.label, run: () => { clearTimeout(timer); show(null); action.run() } } })
  timer = setTimeout(() => show(null), action ? 6000 : 2200)
}

export function subscribeToast(cb: () => void) {
  subs.add(cb)
  return () => { subs.delete(cb) }
}

export const currentToast = () => message
