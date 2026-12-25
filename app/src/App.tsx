import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { IconBook, IconChart, IconGear, IconToday } from './components/icons'
import { Toaster } from './components/toast'
import { toast } from './lib/toast'
import { Button, ErrorNote, Field, Input, Spinner } from './components/ui'
import { cx } from './lib/cx'
import { setSetting, SETTING } from './db/db'
import { useSetting, type StoredProfile } from './db/hooks'
import { Library } from './features/library/Library'
import { Onboarding } from './features/settings/Onboarding'
import { Settings } from './features/settings/Settings'
import { Today } from './features/today/Today'
import { maybeRunCheckin, type CheckinOutcome } from './lib/actions'
import type { ServerConfig } from './lib/api'
import { warmFoodSearch } from './lib/foodIndex'
import { fmt } from './lib/nutrients'
import { importAll, startAutoSync, syncNow } from './lib/sync'
import { useToday } from './lib/useToday'

// Charts (Recharts) are the biggest dependency and only needed on this tab.
const Progress = lazy(() => import('./features/progress/Progress').then((m) => ({ default: m.Progress })))

type Tab = 'today' | 'progress' | 'library' | 'settings'
const TABS: { id: Tab; label: string; icon: () => React.ReactNode }[] = [
  { id: 'today', label: 'Today', icon: IconToday },
  { id: 'progress', label: 'Progress', icon: IconChart },
  { id: 'library', label: 'Foods', icon: IconBook },
  { id: 'settings', label: 'Settings', icon: IconGear },
]

export default function App() {
  const profile = useSetting<StoredProfile>(SETTING.profile)
  const [tab, setTab] = useState<Tab>('today')
  const [restoring, setRestoring] = useState(false)
  const [checkin, setCheckin] = useState<CheckinOutcome | null>(null)
  const today = useToday()

  useEffect(() => {
    // Ask iOS/browsers not to evict our data under storage pressure.
    void navigator.storage?.persist?.()
    void warmFoodSearch().catch(() => {}) // build the search index in the background
    return startAutoSync()
  }, [])

  const hasProfile = !!profile
  useEffect(() => {
    if (hasProfile) void maybeRunCheckin().then((r) => r.ran && setCheckin(r))
  }, [hasProfile, today])

  if (profile === undefined) {
    return <div className="flex h-full items-center justify-center text-muted"><Spinner /></div>
  }
  if (!profile) {
    return (
      <>
        {restoring ? <Restore onBack={() => setRestoring(false)} /> : <Onboarding onRestore={() => setRestoring(true)} />}
        <Toaster />
      </>
    )
  }

  const banner = checkin?.ran && checkin.result ? (
    <div className="mt-3 flex items-center gap-2 rounded-2xl bg-accent-soft py-2 pr-2 pl-4">
      <p className="flex-1 text-sm">
        <b className="font-semibold">Your target is updated.</b> You burn about {fmt(checkin.result.tdee)} kcal a day{checkin.prevTdee && Math.round(checkin.prevTdee) !== Math.round(checkin.result.tdee) ? `, was ${fmt(checkin.prevTdee)}` : ''}.
      </p>
      <button className="min-h-11 px-3 font-semibold text-accent" onClick={() => setCheckin(null)}>OK</button>
    </div>
  ) : undefined

  return (
    <div className="flex h-full flex-col">
      {tab === 'today' && <Today banner={banner} today={today} />}
      {tab === 'progress' && (
        <Suspense fallback={<div className="flex flex-1 items-center justify-center text-muted"><Spinner /></div>}>
          <Progress key={today} />
        </Suspense>
      )}
      {tab === 'library' && <Library />}
      {tab === 'settings' && <Settings />}
      <nav className="safe-bottom shrink-0 border-t border-line bg-bg">
        <div className="mx-auto grid max-w-lg grid-cols-4">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? 'page' : undefined}
              className={cx('flex min-h-13 flex-col items-center justify-center gap-0.5 pt-1.5 text-xs', tab === t.id ? 'font-medium text-accent' : 'text-muted')}
            >
              <t.icon />
              <span className="max-w-full truncate px-0.5">{t.label}</span>
            </button>
          ))}
        </div>
      </nav>
      <Toaster />
    </div>
  )
}

/** On a new phone or after reinstalling: pull everything back from the Worker, or from a backup file. */
function Restore({ onBack }: { onBack: () => void }) {
  const [token, setToken] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const restore = async () => {
    setBusy(true); setError(null)
    await setSetting(SETTING.server, { token: token.trim(), baseUrl: baseUrl.trim() || undefined } satisfies ServerConfig)
    const s = await syncNow()
    setBusy(false)
    if (s.lastError) setError(s.lastError)
    else toast('Restored. If nothing appears, there was no backup on this server yet.')
  }

  return (
    <div className="safe-top above-keyboard fixed inset-x-0 overflow-y-auto">
      <div className="mx-auto max-w-lg space-y-4 px-4 pt-4 pb-8">
        <h1 className="text-2xl font-bold tracking-tight">Get your data back</h1>
        <Field label="App token"><Input type="password" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
        <Field label="Server address (optional)" hint="Leave empty if you open Fuel from that address.">
          <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} inputMode="url" autoCapitalize="none" />
        </Field>
        {error && <ErrorNote>{error}</ErrorNote>}
        <Button className="w-full" onClick={() => restore()} disabled={!token.trim() || busy}>{busy ? <Spinner /> : 'Restore from server'}</Button>
        <Button variant="secondary" className="w-full" onClick={() => fileRef.current?.click()}>Restore from a backup file</Button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden aria-label="Backup file" onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f) return
          try { toast(`Restored ${await importAll(f)} records`) } catch (err) { setError(err instanceof Error ? err.message : "Couldn't restore that file") }
        }} />
        <Button variant="ghost" className="w-full" onClick={onBack}>Back</Button>
      </div>
    </div>
  )
}
