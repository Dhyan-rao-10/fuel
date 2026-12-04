let message: string | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const subs = new Set<() => void>()

/** Shows a short message at the bottom of the screen (rendered by <Toaster />). */
export function toast(msg: string) {
  message = msg
  subs.forEach((f) => f())
  clearTimeout(timer)
  timer = setTimeout(() => {
    message = null
    subs.forEach((f) => f())
  }, 2200)
}

export function subscribeToast(cb: () => void) {
  subs.add(cb)
  return () => { subs.delete(cb) }
}

export const currentToast = () => message
