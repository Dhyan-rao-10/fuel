import { registerSW } from 'virtual:pwa-register'

let registration: ServiceWorkerRegistration | undefined
let lastCheck = 0

/** Reloads into the new version, but never while a screen is open or you're typing. */
function reloadWhenIdle() {
  const busy = document.querySelector('[role="dialog"]') || document.activeElement?.matches('input, select, textarea')
  if (busy) setTimeout(reloadWhenIdle, 2000)
  else window.location.reload()
}

/**
 * Registers the service worker. A new version installs in the background and the app reloads into it.
 * iOS usually resumes a Home Screen app instead of relaunching it, and only checks for updates on a
 * real launch, so also check whenever the app comes back to the foreground.
 */
export function startUpdates() {
  if (!('serviceWorker' in navigator)) return
  // A part of the old version that is no longer there (the scanner, the charts): load the new version.
  window.addEventListener('vite:preloadError', () => window.location.reload())
  registerSW({
    immediate: true,
    onNeedReload: reloadWhenIdle,
    onRegisteredSW(_url, r) {
      registration = r
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && Date.now() - lastCheck > 60_000) void checkForUpdate()
      })
    },
  })
}

/** True if a newer version was found (the app reloads into it once it has downloaded). */
export async function checkForUpdate(): Promise<boolean> {
  lastCheck = Date.now()
  if (!registration || !navigator.onLine) return false
  try {
    await registration.update()
  } catch {
    return false
  }
  return !!(registration.installing || registration.waiting)
}

/** When this version of the app was built. */
export const BUILT_AT = new Date(__BUILD__)
