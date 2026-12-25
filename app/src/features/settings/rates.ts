import type { Goal } from '../../lib/tdee'

export const RATE_OPTIONS: Record<Goal, { value: number; label: string }[]> = {
  gain: [
    { value: 0.1, label: 'Slow, 0.1% a week' },
    { value: 0.25, label: 'Lean, 0.25% a week' },
    { value: 0.5, label: 'Fast, 0.5% a week' },
  ],
  lose: [
    { value: 0.25, label: 'Gentle, 0.25% a week' },
    { value: 0.5, label: 'Steady, 0.5% a week' },
    { value: 0.75, label: 'Fast, 0.75% a week' },
  ],
  maintain: [{ value: 0, label: 'Hold weight' }],
}
