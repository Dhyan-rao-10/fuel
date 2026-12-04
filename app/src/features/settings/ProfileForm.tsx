import { Field, NumberInput, Segmented } from '../../components/ui'
import { ACTIVITY_LEVELS, type Goal, type Profile, type Sex } from '../../lib/tdee'

/** Only pass on values in a sensible range, so half-typed numbers ("1" on the way to 172) aren't saved. */
const within = (min: number, max: number, apply: (v: number) => void) => (v: number | undefined) => {
  if (v != null && v >= min && v <= max) apply(v)
}

// Youngest sensible birth year for adult targets.
const MAX_BIRTH_YEAR = new Date().getFullYear() - 10

const RATE_OPTIONS: Record<Goal, { value: number; label: string }[]> = {
  gain: [
    { value: 0.1, label: 'Slow · 0.1%/wk' },
    { value: 0.25, label: 'Lean · 0.25%/wk' },
    { value: 0.5, label: 'Fast · 0.5%/wk' },
  ],
  lose: [
    { value: 0.25, label: 'Gentle · 0.25%/wk' },
    { value: 0.5, label: 'Steady · 0.5%/wk' },
    { value: 0.75, label: 'Fast · 0.75%/wk' },
  ],
  maintain: [{ value: 0, label: 'Hold weight' }],
}

export function GoalFields({ p, set }: { p: Profile; set: (patch: Partial<Profile>) => void }) {
  return (
    <div className="space-y-4">
      <Field label="Goal">
        <Segmented<Goal>
          value={p.goal}
          onChange={(goal) => set({ goal, ratePctPerWeek: RATE_OPTIONS[goal][Math.min(1, RATE_OPTIONS[goal].length - 1)].value })}
          options={[{ value: 'gain', label: 'Gain muscle' }, { value: 'maintain', label: 'Maintain' }, { value: 'lose', label: 'Lose fat' }]}
        />
      </Field>
      {p.goal !== 'maintain' && (
        <Field
          label="Rate of weight change"
          hint={p.goal === 'gain' ? 'Lean gain keeps extra fat low. 0.25% of body weight a week suits most people past their first year of training.' : undefined}
        >
          <select
            className="h-11 w-full rounded-xl border border-line bg-bg px-3"
            value={p.ratePctPerWeek}
            onChange={(e) => set({ ratePctPerWeek: Number(e.target.value) })}
          >
            {RATE_OPTIONS[p.goal].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Protein (g per kg)" hint="1.6–2.2 for muscle gain">
          <NumberInput value={p.proteinGPerKg} onChange={within(0.8, 3.5, (v) => set({ proteinGPerKg: v }))} />
        </Field>
        <Field label="Fat (min % of kcal)" hint="25–30% is typical">
          <NumberInput value={p.fatPct} onChange={within(15, 50, (v) => set({ fatPct: v }))} />
        </Field>
      </div>
    </div>
  )
}

export function BodyFields({ p, set }: { p: Profile; set: (patch: Partial<Profile>) => void }) {
  return (
    <div className="space-y-4">
      <Field label="Sex (for the starting estimate and nutrient targets)">
        <Segmented<Sex> value={p.sex} onChange={(sex) => set({ sex })} options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Birth year"><NumberInput value={p.birthYear} onChange={within(1920, MAX_BIRTH_YEAR, (v) => set({ birthYear: v }))} /></Field>
        <Field label="Height (cm)"><NumberInput value={p.heightCm} onChange={within(100, 250, (v) => set({ heightCm: v }))} /></Field>
      </div>
      <Field label="Activity (only used until the app learns your real burn)">
        <div className="space-y-2">
          {ACTIVITY_LEVELS.map((a) => (
            <button
              key={a.value}
              onClick={() => set({ activity: a.value })}
              className={`w-full rounded-xl border px-3 py-2 text-left ${p.activity === a.value ? 'border-accent bg-accent-soft' : 'border-line'}`}
            >
              <div className="font-medium">{a.label}</div>
              <div className="text-xs text-muted">{a.hint}</div>
            </button>
          ))}
        </div>
      </Field>
    </div>
  )
}
