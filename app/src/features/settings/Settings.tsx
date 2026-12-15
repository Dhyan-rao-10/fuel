import { useEffect, useRef, useState } from 'react'
import { toast } from '../../lib/toast'
import { Button, Card, ErrorNote, Field, Input, NumberInput, Spinner } from '../../components/ui'
import { alive, db, setSetting, SETTING, type Targets } from '../../db/db'
import { useSetting, useTargets, type StoredProfile } from '../../db/hooks'
import { describeAmount, maybeRunCheckin } from '../../lib/actions'
import { aiUsage, testAiProviders, type AiProviderTest, type AiUsageRow, type ServerConfig } from '../../lib/api'
import { entryNutrients } from '../../db/hooks'
import { fmt } from '../../lib/nutrients'
import { exportAll, getSyncState, importAll, onSyncState, syncNow } from '../../lib/sync'
import type { Profile } from '../../lib/tdee'
import { BUILT_AT, checkForUpdate } from '../../lib/update'
import { BodyFields, GoalFields } from './ProfileForm'

function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="px-1 pb-1.5 text-xs font-semibold tracking-wide text-muted uppercase">{title}</h2>
      <Card className="space-y-4">{children}</Card>
    </section>
  )
}

export function Settings() {
  const profile = useSetting<StoredProfile>(SETTING.profile)
  const current = useTargets()
  const manual = useSetting<Targets>(SETTING.manualTargets)

  const update = (patch: Partial<Profile>) => profile && void setSetting(SETTING.profile, { ...profile, ...patch })

  return (
    <div className="space-y-5 px-4 pb-8">
      <h1 className="pt-2 text-2xl font-semibold">Settings</h1>

      {current && (
        <Section title="Daily targets">
          <div className="tabular">
            <div className="text-2xl font-semibold">{fmt(current.targets.kcal)} kcal</div>
            <div className="text-sm text-muted">
              Protein {current.targets.protein} g · Carbs {current.targets.carbs} g · Fat {current.targets.fat} g
            </div>
            <div className="mt-1 text-xs text-muted">
              {current.manual ? 'Set by you.' : `Adaptive: estimated burn ${fmt(current.tdee)} kcal at ${fmt(current.kg, 1)} kg trend weight.`}
            </div>
          </div>
          <ManualTargets manual={manual ?? null} fallback={current.targets} />
          <CheckinButton />
        </Section>
      )}

      {profile && (
        <Section title="Goal">
          <GoalFields p={profile} set={update} />
        </Section>
      )}

      <Section title="Server, AI and backup">
        <ServerSettings />
      </Section>

      <Section title="Your data">
        <DataSettings />
      </Section>

      {profile && (
        <Section title="About you">
          <BodyFields p={profile} set={update} />
          <Button variant="secondary" className="w-full" onClick={async () => { await setSetting(SETTING.tdee, null); toast('Estimate reset to the formula') }}>
            Reset expenditure estimate
          </Button>
        </Section>
      )}

      <section className="space-y-1 px-1 text-xs text-muted">
        <p>Food data: Indian Nutrient Databank (Vijayakumar et al., 2024, Anuvaad/University of Edinburgh); USDA FoodData Central SR Legacy; Open Food Facts (ODbL).</p>
        <p>Nutrient targets are approximations of ICMR-NIN 2020 RDAs. Not medical advice.</p>
      </section>
    </div>
  )
}

function ManualTargets({ manual, fallback }: { manual: Targets | null; fallback: Targets }) {
  const [draft, setDraft] = useState<Partial<Targets> | null>(null)
  if (!draft) {
    return (
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={() => setDraft(manual ?? fallback)}>{manual ? 'Edit my targets' : 'Set targets myself'}</Button>
        {manual && <Button variant="secondary" className="flex-1" onClick={() => setSetting(SETTING.manualTargets, null)}>Back to adaptive</Button>}
      </div>
    )
  }
  const set = (k: keyof Targets) => (v: number | undefined) => setDraft({ ...draft, [k]: v })
  const complete = draft.kcal != null && draft.kcal >= 800 && draft.protein != null && draft.carbs != null && draft.fat != null
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-2">
        <Field label="kcal"><NumberInput value={draft.kcal} onChange={set('kcal')} /></Field>
        <Field label="Protein"><NumberInput value={draft.protein} onChange={set('protein')} /></Field>
        <Field label="Carbs"><NumberInput value={draft.carbs} onChange={set('carbs')} /></Field>
        <Field label="Fat"><NumberInput value={draft.fat} onChange={set('fat')} /></Field>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={() => setDraft(null)}>Cancel</Button>
        <Button className="flex-1" disabled={!complete} onClick={async () => { await setSetting(SETTING.manualTargets, draft as Targets); setDraft(null) }}>Save</Button>
      </div>
    </div>
  )
}

function CheckinButton() {
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <div>
      <Button variant="secondary" className="w-full" onClick={async () => {
        const r = await maybeRunCheckin(true)
        if (r.ran && r.result) setMsg(`Burn estimate ${fmt(r.prevTdee)} → ${fmt(r.result.tdee)} kcal (from ${r.result.loggedDays} logged days).`)
        else setMsg(`Not enough data yet: needs at least 10 days of weigh-ins and 7 fully logged days${r.result ? ` (you have ${r.result.loggedDays})` : ''}.`)
      }}>Run weekly check-in now</Button>
      {msg && <p className="mt-2 text-sm text-muted">{msg}</p>}
    </div>
  )
}

function ServerSettings() {
  const server = useSetting<ServerConfig>(SETTING.server)
  const [token, setToken] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [usage, setUsage] = useState<AiUsageRow[] | null>(null)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sync, setSync] = useState<Awaited<ReturnType<typeof getSyncState>> | null>(null)
  const [tests, setTests] = useState<Map<string, AiProviderTest> | null>(null)
  const [checking, setChecking] = useState(false)
  const connected = !!server?.token

  // Fill the fields when the saved config loads or changes (adjusting state during render, not in an effect).
  const [shown, setShown] = useState(server)
  if (server !== shown) {
    setShown(server)
    if (server) { setToken(server.token); setBaseUrl(server.baseUrl ?? '') }
  }
  useEffect(() => {
    void getSyncState().then(setSync)
    return onSyncState(setSync)
  }, [])
  // Show today's AI usage as soon as Settings opens, not only after "Save and test".
  useEffect(() => {
    if (connected) void aiUsage().then(setUsage, () => {})
  }, [connected])

  const checkProviders = async () => {
    setChecking(true)
    try {
      const results = await testAiProviders()
      setTests(new Map(results.map((r) => [`${r.provider}:${r.model}`, r])))
      setUsage(await aiUsage())
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Test failed')
    } finally {
      setChecking(false)
    }
  }

  const test = async () => {
    setTesting(true); setError(null); setUsage(null)
    try {
      await setSetting(SETTING.server, { token: token.trim(), baseUrl: baseUrl.trim() || undefined } satisfies ServerConfig)
      setUsage(await aiUsage())
      void syncNow()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Your Cloudflare Worker holds the AI keys and backs up your log. Paste the APP_TOKEN you set when deploying it.
      </p>
      <Field label="App token"><Input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
      <Field label="Server address" hint="Leave empty when this app is opened from your Worker's own address.">
        <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://fuel.yourname.workers.dev" inputMode="url" />
      </Field>
      <Button className="w-full" onClick={() => test()} disabled={!token.trim() || testing}>
        {testing ? <Spinner /> : 'Save and test'}
      </Button>
      {error && <ErrorNote>{error}</ErrorNote>}
      {usage && (
        <div className="divide-y divide-line rounded-xl border border-line text-sm">
          {usage.map((u) => {
            const t = tests?.get(`${u.provider}:${u.model}`)
            const err = t ? t.error : u.lastError
            const off = u.online === false
            return (
              <div key={`${u.provider}:${u.model}`} className="px-3 py-2">
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{u.provider === 'laptop' ? 'Claude on your laptop' : u.provider}</div>
                    <div className="truncate text-xs text-muted">{u.model}</div>
                  </div>
                  {t ? (
                    <span className={t.ok ? 'text-good' : off ? 'text-muted' : 'text-bad'}>{t.ok ? `works · ${(t.ms / 1000).toFixed(1)} s` : off ? 'laptop off' : 'failed'}</span>
                  ) : (
                    <span className={u.configured && !off ? (u.exhausted || u.busy ? 'text-warn' : 'text-good') : 'text-muted'}>
                      {!u.configured ? 'no key' : off ? 'laptop off' : u.exhausted ? 'limit hit today' : u.busy ? 'busy, retrying soon' : `${u.used} used today`}
                    </span>
                  )}
                </div>
                {u.configured && !off && err && !t?.ok && <p className="mt-1 line-clamp-2 text-xs break-all text-muted">{err}</p>}
              </div>
            )
          })}
          <div className="px-3 py-2">
            <Button variant="ghost" className="h-9 w-full" disabled={checking} onClick={() => checkProviders()}>
              {checking ? <Spinner /> : 'Test each AI now'}
            </Button>
          </div>
        </div>
      )}
      {server && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted">
            {sync?.lastError ? <span className="text-bad">Backup failed: {sync.lastError}</span>
              : sync?.lastSyncAt ? `Backed up ${new Date(sync.lastSyncAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}`
              : 'Not backed up yet'}
          </span>
          <Button variant="ghost" className="h-9 px-2" onClick={() => syncNow().then((s) => toast(s.lastError ? 'Backup failed' : 'Backed up'))}>Sync now</Button>
        </div>
      )}
    </div>
  )
}

function DataSettings() {
  const fileRef = useRef<HTMLInputElement>(null)
  const exportCsv = async () => {
    const entries = (await db.entries.toArray()).filter(alive).sort((a, b) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt))
    const rows = [['date', 'meal', 'food', 'brand', 'amount', 'grams', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'source']]
    for (const e of entries) {
      const n = entryNutrients(e)
      rows.push([e.date, e.meal, e.food.name, e.food.brand ?? '', describeAmount(e), String(Math.round(e.grams)),
        ...[n.kcal, n.protein, n.carbs, n.fat, n.fiber].map((v) => (v == null ? '' : v.toFixed(1))), e.food.source])
    }
    const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n')
    download(new Blob([csv], { type: 'text/csv' }), `fuel-log-${new Date().toISOString().slice(0, 10)}.csv`)
  }
  return (
    <div className="space-y-2">
      <Button variant="secondary" className="w-full" onClick={async () => download(await exportAll(), `fuel-backup-${new Date().toISOString().slice(0, 10)}.json`)}>
        Export backup file
      </Button>
      <Button variant="secondary" className="w-full" onClick={() => fileRef.current?.click()}>Restore from backup file</Button>
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={async (e) => {
        const f = e.target.files?.[0]
        if (!f) return
        try { toast(`Restored ${await importAll(f)} records`) } catch (err) { toast(err instanceof Error ? err.message : 'Restore failed') }
        e.target.value = ''
      }} />
      <Button variant="secondary" className="w-full" onClick={() => exportCsv()}>Export food log (CSV)</Button>
      <div className="flex items-center justify-between gap-2 px-1 pt-2 text-sm text-muted">
        <span>Version {BUILT_AT.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
        <Button variant="ghost" className="h-9 px-2" onClick={async () => toast((await checkForUpdate()) ? 'Updating, the app will reload' : 'You have the latest version')}>
          Check for updates
        </Button>
      </div>
    </div>
  )
}
