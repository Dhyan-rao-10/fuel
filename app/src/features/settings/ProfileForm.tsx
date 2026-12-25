import { Field, NumberInput, Segmented } from '../../components/ui'
import { ACTIVITY_LEVELS, type Goal, type Profile, type Sex } from '../../lib/tdee'
import { RATE_OPTIONS } from './rates'

/** Only pass on values in a sensible range, so half-typed numbers ("1" on the way to 172) aren't saved. */
const within = (min: number, max: number, apply: (v: number) => void) => (v: number | undefined) => {
  if (v != null && v >= min && v <= max) apply(v)
}

// Youngest sensible birth year for adult targets.
const MAX_BIRTH_YEAR = new Date().getFullYear() - 10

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
          label="How fast"
          hint={p.goal === 'gain' ? 'Of your body weight. Lean keeps extra fat low.' : undefined}
        >
          <select
            className="min-h-12 w-full rounded-xl border border-line bg-bg px-3"
            value={p.ratePctPerWeek}
            onChange={(e) => set({ ratePctPerWeek: Number(e.target.value) })}
          >
            {RATE_OPTIONS[p.goal].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Protein (g per kg)" hint="1.6 to 2.2 builds muscle">
          <NumberInput value={p.proteinGPerKg} onChange={within(0.8, 3.5, (v) => set({ proteinGPerKg: v }))} />
        </Field>
        <Field label="Fat (% of calories)" hint="25 to 30 is typical">
          <NumberInput value={p.fatPct} onChange={within(15, 50, (v) => set({ fatPct: v }))} />
        </Field>
      </div>
    </div>
  )
}

export function BodyFields({ p, set }: { p: Profile; set: (patch: Partial<Profile>) => void }) {
  return (
    <div className="space-y-4">
      <Field label="Sex">
        <Segmented<Sex> value={p.sex} onChange={(sex) => set({ sex })} options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Birth year"><NumberInput value={p.birthYear} onChange={within(1920, MAX_BIRTH_YEAR, (v) => set({ birthYear: v }))} /></Field>
        <Field label="Height (cm)"><NumberInput value={p.heightCm} onChange={within(100, 250, (v) => set({ heightCm: v }))} /></Field>
      </div>
      <Field label="Activity" hint="Only used until Fuel learns what you really burn.">
        <div className="space-y-2">
          {ACTIVITY_LEVELS.map((a) => (
            <button
              key={a.value}
              onClick={() => set({ activity: a.value })}
              aria-pressed={p.activity === a.value}
              className={`min-h-14 w-full rounded-xl border-2 px-3 py-2 text-left ${p.activity === a.value ? 'border-accent bg-accent-soft' : 'border-transparent bg-surface'}`}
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
