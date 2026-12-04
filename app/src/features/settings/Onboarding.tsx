import { useState } from 'react'
import { Button, Card, Field, NumberInput } from '../../components/ui'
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
    <div className="safe-top safe-bottom mx-auto max-w-lg space-y-5 px-4 py-6">
      <div>
        <h1 className="text-3xl font-semibold">Welcome to Fuel</h1>
        <p className="mt-1 text-muted">A few details for your starting targets. They adjust every week from your real data.</p>
      </div>
      <Field label="Current weight (kg)"><NumberInput value={kg} onChange={setKg} placeholder="e.g. 68.5" /></Field>
      <BodyFields p={p} set={set} />
      <GoalFields p={p} set={set} />
      {targets && (
        <Card>
          <div className="text-sm text-muted">Starting targets</div>
          <div className="tabular mt-1 text-2xl font-semibold">{fmt(targets.kcal)} kcal</div>
          <div className="tabular text-sm text-muted">
            Protein {targets.protein} g · Carbs {targets.carbs} g · Fat {targets.fat} g · estimated burn {fmt(tdee)} kcal
          </div>
        </Card>
      )}
      <Button className="w-full" disabled={!valid} onClick={() => start()}>Start tracking</Button>
      <Button variant="ghost" className="w-full" onClick={onRestore}>I already use Fuel: restore my data</Button>
    </div>
  )
}
