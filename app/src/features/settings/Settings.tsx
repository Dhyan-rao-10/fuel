import { useEffect, useRef, useState } from 'react'
import { Button, Field, Group, NumberInput, Row, Screen, ScreenTitle, Sheet, SwitchRow } from '../../components/ui'
import { alive, db, setSetting, SETTING, type Targets } from '../../db/db'
import { entryNutrients, useSetting, useTargets, type StoredProfile } from '../../db/hooks'
import { describeAmount, maybeRunCheckin } from '../../lib/actions'
import type { ServerConfig } from '../../lib/api'
import { fmt } from '../../lib/nutrients'
import { exportAll, getSyncState, importAll, onSyncState, syncNow } from '../../lib/sync'
import type { Profile } from '../../lib/tdee'
import { toast } from '../../lib/toast'
import { BUILT_AT, checkForUpdate } from '../../lib/update'
import { BodyFields, GoalFields } from './ProfileForm'
import { RATE_OPTIONS } from './rates'
import { AiSheet, ServerSheet } from './ServerSheets'

function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
const stamp = () => new Date().toISOString().slice(0, 10)

async function exportCsv() {
  const entries = (await db.entries.toArray()).filter(alive).sort((a, b) => (a.date + a.createdAt).localeCompare(b.date + b.createdAt))
  const rows = [['date', 'meal', 'food', 'brand', 'amount', 'grams', 'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'source']]
  for (const e of entries) {
    const n = entryNutrients(e)
    rows.push([e.date, e.meal, e.food.name, e.food.brand ?? '', describeAmount(e), String(Math.round(e.grams)),
      ...[n.kcal, n.protein, n.carbs, n.fat, n.fiber].map((v) => (v == null ? '' : v.toFixed(1))), e.food.source])
  }
  const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n')
  download(new Blob([csv], { type: 'text/csv' }), `fuel-log-${stamp()}.csv`)
}

type Open = 'target' | 'goal' | 'body' | 'server' | 'ai' | 'about'
const GOAL_NAME = { gain: 'Gain muscle', maintain: 'Maintain', lose: 'Lose fat' }

export function Settings() {
  const profile = useSetting<StoredProfile>(SETTING.profile)
  const current = useTargets()
  const server = useSetting<ServerConfig>(SETTING.server)
  const photoScan = useSetting<boolean>(SETTING.photoScan)
  const [open, setOpen] = useState<Open | null>(null)
  const [sync, setSync] = useState<Awaited<ReturnType<typeof getSyncState>> | null>(null)
  const [backingUp, setBackingUp] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    void getSyncState().then(setSync)
    return onSyncState(setSync)
  }, [])

  const update = (patch: Partial<Profile>) => profile && void setSetting(SETTING.profile, { ...profile, ...patch })
  const close = () => setOpen(null)
  const pace = profile && RATE_OPTIONS[profile.goal].find((o) => o.value === profile.ratePctPerWeek)?.label.split(',')[0].toLowerCase()
  const connected = !!server?.token

  return (
    <>
      <Screen>
        <ScreenTitle>Settings</ScreenTitle>

        <Group title="You" className="pt-2">
          <Row title="Daily target" detail={current ? `${current.targets.protein} g protein${current.manual ? ' · set by you' : ''}` : undefined} value={current ? `${fmt(current.targets.kcal)} kcal` : ''} onClick={() => setOpen('target')} />
          <Row title="Goal" value={profile ? `${GOAL_NAME[profile.goal]}${profile.goal !== 'maintain' && pace ? `, ${pace}` : ''}` : ''} onClick={() => setOpen('goal')} />
          <Row title="About you" value={profile ? `${profile.heightCm} cm` : ''} onClick={() => setOpen('body')} />
        </Group>

        <Group title="Barcodes">
          <SwitchRow
            title="Scan with a photo"
            detail="Stops iPhone asking to use the camera. Takes one more tap than the live camera."
            on={photoScan === true}
            onChange={(on) => void setSetting(SETTING.photoScan, on)}
          />
        </Group>

        <Group title="AI and backup">
          {connected && <Row title="AI" detail="Which ones are working" onClick={() => setOpen('ai')} />}
          {connected && (
            <Row
              opens={false}
              title={backingUp ? 'Backing up…' : 'Back up now'}
              detail={sync?.lastError ? <span className="text-bad">Last try failed: {sync.lastError}</span>
                : sync?.lastSyncAt ? `Last backed up ${new Date(sync.lastSyncAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'Not backed up yet'}
              onClick={async () => {
                if (backingUp) return
                setBackingUp(true)
                const s = await syncNow()
                setBackingUp(false)
                toast(s.lastError ? "Couldn't back up" : 'Backed up')
              }}
            />
          )}
          <Row title="Server" value={connected ? 'Connected' : 'Not set up'} onClick={() => setOpen('server')} />
        </Group>

        <Group title="Your data">
          <Row title="Save a backup file" onClick={async () => download(await exportAll(), `fuel-backup-${stamp()}.json`)} />
          <Row title="Restore from a backup file" onClick={() => file.current?.click()} />
          <Row title="Save the food log as a spreadsheet" onClick={() => void exportCsv()} />
        </Group>
        <input ref={file} type="file" accept="application/json,.json" hidden aria-label="Backup file" onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try { toast(`Restored ${await importAll(f)} records`) } catch (err) { toast(err instanceof Error ? err.message : "Couldn't restore that file") }
        }} />

        <Group title="App">
          <Row
            title="Check for updates"
            detail={`This version is from ${BUILT_AT.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`}
            onClick={async () => toast((await checkForUpdate()) ? 'Updating. Fuel will reload.' : 'You have the latest version')}
          />
          <Row title="Where the numbers come from" onClick={() => setOpen('about')} />
        </Group>
      </Screen>

      {open === 'target' && current && <TargetSheet onClose={close} />}
      {open === 'goal' && profile && (
        <Sheet title="Goal" size="auto" onClose={close} footer={<Button className="w-full" onClick={close}>Done</Button>}>
          <div className="px-4 pt-1 pb-2"><GoalFields p={profile} set={update} /></div>
        </Sheet>
      )}
      {open === 'body' && profile && (
        <Sheet title="About you" onClose={close} footer={<Button className="w-full" onClick={close}>Done</Button>}>
          <div className="px-4 pt-1 pb-4"><BodyFields p={profile} set={update} /></div>
        </Sheet>
      )}
      {open === 'server' && <ServerSheet onClose={close} />}
      {open === 'ai' && <AiSheet onClose={close} />}
      {open === 'about' && (
        <Sheet title="Where the numbers come from" size="auto" onClose={close}>
          <div className="space-y-3 px-4 pt-1 pb-4 text-sm">
            <p>Indian dishes: Indian Nutrient Databank (Vijayakumar et al., 2024, Anuvaad and the University of Edinburgh).</p>
            <p>Other foods: USDA FoodData Central, SR Legacy.</p>
            <p>Barcodes: Open Food Facts (ODbL).</p>
            <p>Vitamin and mineral goals are close to ICMR-NIN 2020. This isn't medical advice.</p>
          </div>
        </Sheet>
      )}
    </>
  )
}

/** The daily target: worked out weekly, or your own numbers. */
function TargetSheet({ onClose }: { onClose: () => void }) {
  const current = useTargets()
  const manual = useSetting<Targets>(SETTING.manualTargets)
  const [draft, setDraft] = useState<Partial<Targets> | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  if (!current) return null
  const set = (k: keyof Targets) => (v: number | undefined) => setDraft((d) => ({ ...d, [k]: v }))
  const complete = draft && draft.kcal != null && draft.kcal >= 800 && draft.protein != null && draft.carbs != null && draft.fat != null

  if (draft) {
    return (
      <Sheet
        title="Your own target"
        size="auto"
        onClose={() => setDraft(null)}
        footer={<Button className="w-full" disabled={!complete} onClick={async () => { await setSetting(SETTING.manualTargets, draft as Targets); setDraft(null) }}>Save</Button>}
      >
        <div className="space-y-4 px-4 pt-1 pb-2">
          <Field label="Calories (kcal)"><NumberInput value={draft.kcal} onChange={set('kcal')} /></Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Protein (g)"><NumberInput value={draft.protein} onChange={set('protein')} /></Field>
            <Field label="Carbs (g)"><NumberInput value={draft.carbs} onChange={set('carbs')} /></Field>
            <Field label="Fat (g)"><NumberInput value={draft.fat} onChange={set('fat')} /></Field>
          </div>
        </div>
      </Sheet>
    )
  }
  return (
    <Sheet title="Daily target" size="auto" onClose={onClose}>
      <div className="px-4 pb-4">
        <p className="tabular"><b className="text-4xl font-bold tracking-tight">{fmt(current.targets.kcal)}</b> <span className="text-lg text-muted">kcal</span></p>
        <p className="tabular pt-1 text-sm text-muted">Protein {current.targets.protein} g · Carbs {current.targets.carbs} g · Fat {current.targets.fat} g</p>
        <p className="pt-3 text-sm">
          {current.manual ? 'You set this yourself, so it stays put.' : `You burn about ${fmt(current.tdee)} kcal a day. Fuel checks this every week and adjusts your target to match your goal.`}
        </p>
        <Group>
          {current.manual
            ? <Row title="Let Fuel work it out" onClick={() => void setSetting(SETTING.manualTargets, null)} />
            : null}
          <Row title={manual ? 'Change my numbers' : 'Set my own'} onClick={() => setDraft(manual ?? current.targets)} />
          <Row title="Check again now" detail={msg ?? undefined} onClick={async () => {
            const r = await maybeRunCheckin(true)
            if (r.ran && r.result) setMsg(`Now ${fmt(r.result.tdee)} kcal a day burned, was ${fmt(r.prevTdee)}`)
            else setMsg(`Needs 10 days of weigh-ins and 7 full days of food${r.result ? `. You have ${r.result.loggedDays} full days` : ''}`)
          }} />
          <Row title="Start the estimate over" detail="Goes back to a guess from your height, weight and activity" onClick={async () => {
            const before = current.tdee
            await setSetting(SETTING.tdee, null)
            toast('Estimate started over', { label: 'Undo', run: () => void setSetting(SETTING.tdee, before) })
          }} />
        </Group>
      </div>
    </Sheet>
  )
}
