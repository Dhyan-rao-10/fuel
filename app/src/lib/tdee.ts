import { addDays, daysBetween, dayRange } from './dates'
import { trendOn, type TrendPoint } from './trend'

export type Sex = 'male' | 'female'
export type Goal = 'gain' | 'maintain' | 'lose'

export interface Profile {
  sex: Sex
  birthYear: number
  heightCm: number
  /** Multiplier for the starting estimate only; the adaptive estimate replaces it over time. */
  activity: number
  goal: Goal
  /** Target rate of weight change, % of body weight per week (always positive). */
  ratePctPerWeek: number
  proteinGPerKg: number
  /** Minimum share of calories from fat, %. */
  fatPct: number
}

export interface Targets {
  kcal: number
  protein: number
  carbs: number
  fat: number
}

export const ACTIVITY_LEVELS = [
  { value: 1.2, label: 'Mostly sitting', hint: 'Desk job, little walking' },
  { value: 1.375, label: 'Lightly active', hint: 'Some walking, 2–3 workouts a week' },
  { value: 1.55, label: 'Active', hint: 'On your feet a lot or 4–5 workouts a week' },
  { value: 1.725, label: 'Very active', hint: 'Physical job or daily hard training' },
] as const

/** kcal per kg of body-weight change (mixed tissue). */
export const KCAL_PER_KG = 7700

export function mifflinBmr(sex: Sex, kg: number, heightCm: number, age: number): number {
  return 10 * kg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161)
}

export function initialTdee(p: Profile, kg: number, year = new Date().getFullYear()): number {
  return Math.round(mifflinBmr(p.sex, kg, p.heightCm, year - p.birthYear) * p.activity)
}

/** The rate of weight change you're aiming for, kg per week (negative when losing). */
export function goalPace(p: Pick<Profile, 'goal' | 'ratePctPerWeek'>, kg: number): number {
  const sign = p.goal === 'gain' ? 1 : p.goal === 'lose' ? -1 : 0
  return (sign * p.ratePctPerWeek * kg) / 100
}

export function computeTargets(p: Profile, tdee: number, kg: number): Targets {
  const kcal = Math.round((tdee + (goalPace(p, kg) * KCAL_PER_KG) / 7) / 10) * 10
  const protein = Math.round(p.proteinGPerKg * kg)
  const fat = Math.round(Math.max((kcal * p.fatPct) / 100 / 9, 0.6 * kg))
  const carbs = Math.max(0, Math.round((kcal - 4 * protein - 9 * fat) / 4))
  return { kcal, protein, carbs, fat }
}

export interface CheckinInput {
  prevTdee: number
  /** Total kcal per fully logged day. Days that are missing or marked incomplete are left out. */
  intake: Map<string, number>
  trend: TrendPoint[]
  /** Last day of the window (normally yesterday). */
  endDate: string
  windowDays?: number
}

export interface CheckinResult {
  tdee: number
  /** Raw energy-balance estimate for the window, before smoothing. */
  observed?: number
  loggedDays: number
  windowDays: number
  /** Trend weight change across the window, kg. */
  trendChange?: number
  avgIntake?: number
  status: 'updated' | 'not-enough-data'
}

const MIN_LOGGED_DAYS = 7
const MAX_WEEKLY_CHANGE = 150

/**
 * Adaptive expenditure: energy out = energy in - energy stored.
 * Over the window, average intake minus the trend-weight change (in kcal) per day gives the
 * observed expenditure. It's blended into the previous estimate (more data = more weight) and
 * capped at ±150 kcal per check-in so one noisy week can't swing targets.
 */
export function weeklyCheckin({ prevTdee, intake, trend, endDate, windowDays = 21 }: CheckinInput): CheckinResult {
  const start = addDays(endDate, -(windowDays - 1))
  const logged = dayRange(start, endDate).filter((d) => intake.has(d))
  const tStart = trendOn(trend, start)
  const tEnd = trendOn(trend, endDate)
  const base = { loggedDays: logged.length, windowDays }

  if (logged.length < MIN_LOGGED_DAYS || tStart == null || tEnd == null || trend[0].date > start) {
    return { ...base, tdee: prevTdee, status: 'not-enough-data' }
  }

  const avgIntake = logged.reduce((s, d) => s + intake.get(d)!, 0) / logged.length
  const span = daysBetween(start, endDate)
  const trendChange = tEnd - tStart
  const observed = avgIntake - (trendChange * KCAL_PER_KG) / span

  const confidence = logged.length / windowDays
  const k = 0.5 * confidence
  let next = prevTdee + k * (observed - prevTdee)
  next = Math.min(prevTdee + MAX_WEEKLY_CHANGE, Math.max(prevTdee - MAX_WEEKLY_CHANGE, next))
  next = Math.min(6000, Math.max(1200, next))

  return {
    ...base,
    tdee: Math.round(next),
    observed: Math.round(observed),
    trendChange,
    avgIntake: Math.round(avgIntake),
    status: 'updated',
  }
}
