import { useEffect, useState } from 'react'
import { Button, Empty, ErrorNote, Field, Input, Sheet, Skeleton, Spinner } from '../../components/ui'
import { setSetting, SETTING } from '../../db/db'
import { useSetting } from '../../db/hooks'
import { aiUsage, testAiProviders, type AiProviderTest, type AiUsageRow, type ServerConfig } from '../../lib/api'
import { syncNow } from '../../lib/sync'
import { toast } from '../../lib/toast'

/** "groq" and "qwen/qwen3.8-27b" as something you'd recognise. */
const NAMES: Record<string, string> = { laptop: 'Claude on your laptop', gemini: 'Google Gemini', groq: 'Groq', openrouter: 'OpenRouter', cloudflare: 'Cloudflare', mock: 'Test AI' }

/** Where Fuel's server is and the token that opens it. */
export function ServerSheet({ onClose }: { onClose: () => void }) {
  const server = useSetting<ServerConfig>(SETTING.server)
  return server === undefined ? null : <ServerForm server={server} onClose={onClose} />
}

function ServerForm({ server, onClose }: { server: ServerConfig | null; onClose: () => void }) {
  const [token, setToken] = useState(server?.token ?? '')
  const [baseUrl, setBaseUrl] = useState(server?.baseUrl ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setBusy(true); setError(null)
    try {
      await setSetting(SETTING.server, { token: token.trim(), baseUrl: baseUrl.trim() || undefined } satisfies ServerConfig)
      await aiUsage() // proves the token works
      void syncNow()
      toast('Connected')
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      title="Server"
      size="auto"
      onClose={onClose}
      footer={<Button className="w-full" onClick={save} disabled={!token.trim() || busy}>{busy ? <Spinner /> : 'Save and test'}</Button>}
    >
      <div className="space-y-4 px-4 pt-1 pb-2">
        <p className="text-sm text-muted">Your own server runs the AI and keeps your backup.</p>
        <Field label="App token" hint="The APP_TOKEN you set when you deployed it."><Input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} /></Field>
        <Field label="Address" hint="Leave empty if you open Fuel from that address."><Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://fuel.yourname.workers.dev" inputMode="url" autoCapitalize="none" /></Field>
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    </Sheet>
  )
}

/** Each AI Fuel can use, in the order it tries them, and whether it's working today. */
export function AiSheet({ onClose }: { onClose: () => void }) {
  const [usage, setUsage] = useState<AiUsageRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tests, setTests] = useState<Map<string, AiProviderTest> | null>(null)
  const [checking, setChecking] = useState(false)
  useEffect(() => { aiUsage().then(setUsage, (e: unknown) => setError(e instanceof Error ? e.message : String(e))) }, [])

  const check = async () => {
    setChecking(true)
    try {
      setTests(new Map((await testAiProviders()).map((r) => [`${r.provider}:${r.model}`, r])))
      setUsage(await aiUsage())
    } catch (e) {
      toast(e instanceof Error ? e.message : 'The test failed')
    } finally {
      setChecking(false)
    }
  }
  const state = (u: AiUsageRow, t?: AiProviderTest): [string, string] => {
    if (!u.configured) return ['Not set up', 'text-muted']
    if (u.online === false) return ['Off', 'text-muted']
    if (t) return t.ok ? [`Works, ${(t.ms / 1000).toFixed(1)} s`, 'text-good'] : ['Failed', 'text-bad']
    if (u.exhausted) return ['Used up today', 'text-warn']
    if (u.busy) return ['Busy', 'text-warn']
    return [u.used ? `Ready, used ${u.used}× today` : 'Ready', 'text-good']
  }
  return (
    <Sheet
      title="AI"
      size="auto"
      onClose={onClose}
      footer={usage && <Button variant="secondary" className="w-full" disabled={checking} onClick={check}>{checking ? <><Spinner /> Testing…</> : 'Test them all'}</Button>}
    >
      <div className="px-4 pb-2">
        <p className="pb-3 text-sm text-muted">Fuel tries these from the top until one answers.</p>
        {error && <ErrorNote>{error}</ErrorNote>}
        {!usage && !error && <Skeleton rows={4} />}
        {usage?.length === 0 && <Empty>No AI is set up on your server.</Empty>}
        <div className="divide-y divide-line">
          {usage?.map((u) => {
            const t = tests?.get(`${u.provider}:${u.model}`)
            const [text, colour] = state(u, t)
            const problem = t ? t.error : u.lastError
            return (
              <div key={`${u.provider}:${u.model}`} className="py-3">
                <div className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1">{NAMES[u.provider] ?? u.provider}</span>
                  <span className={`shrink-0 text-sm ${colour}`}>{text}</span>
                </div>
                <p className="truncate text-xs text-muted">{u.model}</p>
                {u.configured && u.online !== false && problem && !t?.ok && <p className="mt-1 line-clamp-2 text-xs break-words text-muted">{problem}</p>}
              </div>
            )
          })}
        </div>
      </div>
    </Sheet>
  )
}
