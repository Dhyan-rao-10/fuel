import { useState } from 'react'
import { Button, Field, NumberInput } from '../../components/ui'
import { setSetting, SETTING } from '../../db/db'
import type { StoredProfile } from '../../db/hooks'
import { logWeight } from '../../lib/actions'
import { dayKey } from '../../lib/dates'
import { fmt } from '../../lib/nutrients'
import { computeTargets, initialTdee, type Profile } from '../../lib/tdee'
import { BodyFields, GoalFields } from './ProfileForm'

const DEFAULTS: Profile = {
  sex: 'male', birthYear: 2004, heightCm: 172, activity: 1.375,
  goal: 'gain', ratePctPerWeek: 0.25, proteinGPerKg: 2, fatPct: 25,
}

export function Onboarding({ onRestore }: { onRestore: () => void }) {
  const [p, setP] = useState<Profile>(DEFAULTS)
  const [kg, setKg] = useState<number>()
  const set = (patch: Partial<Profile>) => setP((s) => ({ ...s, ...patch }))
  const valid = kg && kg > 30 && kg < 300 && p.heightCm > 100 && p.birthYear > 1920
  const tdee = valid ? initialTdee(p, kg!) : undefined
  const targets = valid ? computeTargets(p, tdee!, kg!) : undefined

  const start = async () => {
    if (!valid || !kg) return
    await setSetting(SETTING.profile, { ...p, startKg: kg } satisfies StoredProfile)
    await setSetting(SETTING.tdee, tdee)
    await logWeight(dayKey(), kg!)
  }

  return (
    <div className="safe-top above-keyboard fixed inset-x-0 flex flex-col">
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-lg space-y-6 px-4 pt-4 pb-8">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Welcome to Fuel</h1>
            <p className="pt-1 text-muted">Tell it about you and it sets your first target.</p>
          </div>
          <Field label="Your weight (kg)"><NumberInput value={kg} onChange={setKg} placeholder="68.5" /></Field>
          <GoalFields p={p} set={set} />
          <BodyFields p={p} set={set} />
          <Button variant="ghost" className="w-full" onClick={onRestore}>I already use Fuel</Button>
        </div>
      </main>
      <div className="safe-bottom shrink-0 border-t border-line bg-bg px-4 pt-3">
        <div className="mx-auto max-w-lg pb-3">
          {targets && (
            <p className="tabular pb-3 text-center text-sm text-muted">
              <b className="text-lg text-text">{fmt(targets.kcal)} kcal</b> a day · {targets.protein} g protein
            </p>
          )}
          <Button className="w-full" disabled={!valid} onClick={() => start()}>{valid ? 'Start' : 'Enter your weight to start'}</Button>
        </div>
      </div>
    </div>
  )
}
