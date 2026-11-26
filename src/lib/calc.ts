import type { ActivityLevel, Profile, Sex } from '../db'
import { addDays, ageFrom, diffDays, iso } from './date'
import { minCaloriesFor, type Settings } from './settings'

export const KCAL_PER_KG = 7700

export const ACTIVITY: Record<ActivityLevel, { label: string; detail: string; factor: number }> = {
  sedentary: { label: 'Mostly sitting', detail: 'Desk job, little exercise', factor: 1.2 },
  light: { label: 'Lightly active', detail: 'Workouts 1–2 times a week', factor: 1.375 },
  moderate: { label: 'Active', detail: 'Workouts 3–5 times a week', factor: 1.55 },
  active: { label: 'Very active', detail: 'Hard training 6–7 days a week', factor: 1.725 },
  athlete: { label: 'Athlete', detail: 'Physical job plus daily training', factor: 1.9 },
}

/** Mifflin–St Jeor */
export function bmr(sex: Sex, kg: number, cm: number, age: number): number {
  return 10 * kg + 6.25 * cm - 5 * age + (sex === 'male' ? 5 : -161)
}

export function bmi(kg: number, cm: number): number {
  const m = cm / 100
  return kg / (m * m)
}

export function bmiLabel(v: number): string {
  if (v < 18.5) return 'Underweight'
  if (v < 25) return 'Healthy'
  if (v < 30) return 'Overweight'
  return 'Obese'
}

export interface Plan {
  calories: number
  protein: number
  carbs: number
  fat: number
  bmr: number
  tdee: number
  baselineFactor: number
  dailyDelta: number // negative = deficit
  weeklyChangeKg: number
  projectedDate?: string
  warnings: string[]
  weightKg: number
  computedAt: number
  computedFor: string
}

export function computePlan(p: Profile, s: Settings, weightKg: number, today: string = iso()): Plan {
  const age = ageFrom(p.birthday, today)
  const b = bmr(p.sex, weightKg, p.heightCm, age)
  // When exercise is added back, the baseline only covers daily living; workouts are added on top each day.
  const baselineFactor = s.addBurned ? ACTIVITY.sedentary.factor : ACTIVITY[p.activity].factor
  const tdee = b * baselineFactor
  const floor = minCaloriesFor(s, p.sex)
  const warnings: string[] = []

  let target = tdee
  let projectedDate: string | undefined

  if (p.planMode === 'calories') {
    target = p.customCalories || Math.round(tdee)
    if (target < floor) warnings.push(`This is below the ${floor.toLocaleString()} kcal minimum generally advised without medical supervision.`)
  } else if (p.goal !== 'maintain') {
    const diff = weightKg - p.goalWeightKg // + means weight to lose
    const losing = diff > 0
    if (Math.abs(diff) < 0.2) {
      target = tdee
    } else {
      const days = Math.max(7, diffDays(p.targetDate, today))
      let delta = (Math.abs(diff) * KCAL_PER_KG) / days
      if (losing) {
        const maxWeekly = weightKg * 0.01 // ~1% bodyweight per week is a sensible upper limit
        if ((delta * 7) / KCAL_PER_KG > maxWeekly * 1.05) {
          warnings.push('Your target date needs more than ~1% of body weight per week. The plan is capped at a safer pace.')
          delta = (maxWeekly * KCAL_PER_KG) / 7
        }
        target = tdee - delta
        if (target < floor) {
          target = floor
          warnings.push(`Calories are held at a ${floor.toLocaleString()} kcal minimum.`)
        }
      } else {
        if (delta > 700) {
          delta = 700
          warnings.push('Gaining faster than ~0.6 kg (1.4 lb) a week is mostly fat. The plan is capped.')
        }
        target = tdee + delta
      }
    }
  }

  target = Math.round(target / 10) * 10
  const dailyDelta = target - tdee
  const weeklyChangeKg = (dailyDelta * 7) / KCAL_PER_KG

  if (p.goal !== 'maintain' && Math.abs(dailyDelta) > 50) {
    const diff = p.goalWeightKg - weightKg
    if (Math.sign(diff) === Math.sign(dailyDelta)) {
      const days = Math.ceil((Math.abs(diff) * KCAL_PER_KG) / Math.abs(dailyDelta))
      if (days < 3650) projectedDate = addDays(today, days)
    }
  }

  // Macros
  let protein: number, fat: number, carbs: number
  if (s.macroMode === 'custom') {
    const t = s.split.protein + s.split.carbs + s.split.fat || 100
    protein = (target * (s.split.protein / t)) / 4
    carbs = (target * (s.split.carbs / t)) / 4
    fat = (target * (s.split.fat / t)) / 9
  } else {
    // protein scaled to goal weight when losing (more sensible at higher body fat)
    const ref = p.goal === 'lose' ? Math.min(weightKg, Math.max(p.goalWeightKg, weightKg * 0.8)) : weightKg
    protein = Math.min(s.proteinPerKg * ref, (target * 0.4) / 4)
    fat = (target * (s.fatPct / 100)) / 9
    carbs = Math.max(0, (target - protein * 4 - fat * 9) / 4)
  }

  return {
    calories: target,
    protein: Math.round(protein),
    carbs: Math.round(carbs),
    fat: Math.round(fat),
    bmr: Math.round(b),
    tdee: Math.round(tdee),
    baselineFactor,
    dailyDelta: Math.round(dailyDelta),
    weeklyChangeKg,
    projectedDate,
    warnings,
    weightKg,
    computedAt: Date.now(),
    computedFor: today,
  }
}

/** kcal = MET × 3.5 × kg / 200 × minutes */
export function metCalories(met: number, kg: number, minutes: number): number {
  return (met * 3.5 * kg * minutes) / 200
}

export const WORKOUTS: { id: string; name: string; icon: string; met: [number, number, number] }[] = [
  { id: 'run', name: 'Running', icon: 'run', met: [7, 9.8, 12.3] },
  { id: 'walk', name: 'Walking', icon: 'walk', met: [2.8, 3.8, 5] },
  { id: 'lift', name: 'Weights', icon: 'dumbbell', met: [3.5, 5, 6] },
  { id: 'bike', name: 'Cycling', icon: 'bike', met: [5.8, 8, 10.5] },
  { id: 'hiit', name: 'HIIT', icon: 'bolt', met: [6, 8, 10] },
  { id: 'swim', name: 'Swimming', icon: 'swim', met: [5.8, 8.3, 10] },
  { id: 'hike', name: 'Hiking', icon: 'mountain', met: [5.3, 6.5, 7.8] },
  { id: 'sport', name: 'Sports', icon: 'ball', met: [5, 7, 9] },
  { id: 'yoga', name: 'Yoga', icon: 'leaf', met: [2.5, 3, 4] },
  { id: 'row', name: 'Rowing', icon: 'waves', met: [4.8, 7, 8.5] },
  { id: 'elliptical', name: 'Elliptical', icon: 'loop', met: [4.6, 5, 6.5] },
  { id: 'other', name: 'Other', icon: 'pulse', met: [3, 5, 7] },
]

export const INTENSITY: Record<'light' | 'moderate' | 'intense', { label: string; idx: number; detail: string }> = {
  light: { label: 'Light', idx: 0, detail: 'Easy pace, could hold a conversation' },
  moderate: { label: 'Moderate', idx: 1, detail: 'Breathing harder, steady effort' },
  intense: { label: 'Intense', idx: 2, detail: 'Near max effort, hard to talk' },
}

/** Least-squares slope of weight (kg/day) */
export function weightTrend(points: { date: string; kg: number }[]): { slope: number; intercept: number } | null {
  if (points.length < 2) return null
  const t0 = points[0].date
  const xs = points.map((p) => diffDays(p.date, t0))
  const ys = points.map((p) => p.kg)
  const n = xs.length
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const my = ys.reduce((a, b) => a + b, 0) / n
  let num = 0,
    den = 0
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my)
    den += (xs[i] - mx) ** 2
  }
  if (den === 0) return null
  const slope = num / den
  return { slope, intercept: my - slope * mx }
}
