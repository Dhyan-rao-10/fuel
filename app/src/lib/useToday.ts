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
