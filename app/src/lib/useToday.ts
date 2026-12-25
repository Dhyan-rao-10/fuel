import { useEffect, useState } from 'react'
import { dayKey } from './dates'

/**
 * Today's day key, kept current. iOS resumes a Home Screen app instead of relaunching it, so
 * without this the app opened in the morning would still be on yesterday.
 */
export function useToday(): string {
  const [today, setToday] = useState(() => dayKey())
  useEffect(() => {
    const check = () => setToday(dayKey())
    const timer = setInterval(check, 60_000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('pageshow', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('pageshow', check)
    }
  }, [])
  return today
}

/** The time, kept fresh to within a few minutes and whenever the app comes back on screen. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => document.visibilityState === 'visible' && setNow(new Date())
    const t = setInterval(tick, 5 * 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick) }
  }, [])
  return now
}
