import { useLiveQuery } from 'dexie-react-hooks'
import { db, kvGet, kvSet, totals, type Entry, type Profile, type Weight, type Workout } from '../db'
import { computePlan, type Plan } from './calc'
import { addDays, diffDays, iso } from './date'
import { getSettings, useSettings, type Settings } from './settings'

export async function latestWeight(): Promise<Weight | undefined> {
  return db.weights.orderBy('time').last()
}

/** Recompute and snapshot the daily plan (called on weigh-in or goal changes, not every day). */
export async function recomputePlan(): Promise<{ before?: Plan; after?: Plan }> {
  const profile = await kvGet<Profile>('profile')
  if (!profile) return {}
  const s = await getSettings()
  const w = await latestWeight()
  const before = await kvGet<Plan>('plan')
  const after = computePlan(profile, s, w?.kg ?? profile.startWeightKg)
  await kvSet('plan', after)
  return { before, after }
}

export function useProfile(): Profile | undefined | null {
  return useLiveQuery(async () => (await kvGet<Profile>('profile')) ?? null, [], undefined)
}

export function usePlan(): Plan | undefined {
  return useLiveQuery(() => kvGet<Plan>('plan'), [], undefined)
}

export function useWeights(): Weight[] {
  return useLiveQuery(() => db.weights.orderBy('time').toArray(), [], []) || []
}

export function useLatestWeight(): Weight | undefined {
  return useLiveQuery(() => latestWeight(), [], undefined)
}

export interface DaySummary {
  date: string
  entries: Entry[]
  workouts: Workout[]
  eaten: { calories: number; protein: number; carbs: number; fat: number; fiber: number; sugar: number; sodium: number }
  burned: number
  burnedAdded: number
  activeKcal?: number
  steps?: number
  goal: { calories: number; protein: number; carbs: number; fat: number }
  left: { calories: number; protein: number; carbs: number; fat: number }
}

export function summarize(
  date: string,
  entries: Entry[],
  workouts: Workout[],
  health: { activeKcal?: number; steps?: number } | undefined,
  plan: Plan | undefined,
  s: Settings,
): DaySummary {
  const eaten = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0 }
  for (const e of entries) {
    if (e.status !== 'done') continue
    const t = totals(e)
    eaten.calories += t.calories
    eaten.protein += t.protein
    eaten.carbs += t.carbs
    eaten.fat += t.fat
    eaten.fiber += t.fiber || 0
    eaten.sugar += t.sugar || 0
    eaten.sodium += t.sodium || 0
  }
  const healthKcal = s.health.enabled ? health?.activeKcal || 0 : 0
  const manual = workouts.filter((w) => !(healthKcal > 0 && w.inHealth)).reduce((a, w) => a + w.calories, 0)
  const burned = Math.round(healthKcal + manual)
  const burnedAdded = s.addBurned ? Math.round((burned * s.addBurnedPct) / 100) : 0
  const base = plan ?? { calories: 2000, protein: 150, carbs: 200, fat: 65 }
  const scale = base.calories > 0 ? (base.calories + burnedAdded) / base.calories : 1
  const goal = {
    calories: Math.round(base.calories + burnedAdded),
    protein: base.protein,
    // extra budget from exercise goes to carbs and fat
    carbs: Math.round(base.carbs * scale),
    fat: Math.round(base.fat * scale),
  }
  return {
    date,
    entries,
    workouts,
    eaten,
    burned,
    burnedAdded,
    activeKcal: health?.activeKcal,
    steps: health?.steps,
    goal,
    left: {
      calories: goal.calories - eaten.calories,
      protein: goal.protein - eaten.protein,
      carbs: goal.carbs - eaten.carbs,
      fat: goal.fat - eaten.fat,
    },
  }
}

export function useDay(date: string): DaySummary | undefined {
  const s = useSettings()
  const plan = usePlan()
  const data = useLiveQuery(
    async () => {
      const [entries, workouts, health] = await Promise.all([
        db.entries.where('date').equals(date).sortBy('time'),
        db.workouts.where('date').equals(date).sortBy('time'),
        db.health.get(date),
      ])
      return { entries: entries.reverse(), workouts: workouts.reverse(), health }
    },
    [date],
    undefined,
  )
  if (!data) return undefined
  return summarize(date, data.entries, data.workouts, data.health, plan, s)
}

/** Per-day calorie totals for a date range (inclusive) */
export function useRange(from: string, to: string) {
  return useLiveQuery(
    async () => {
      const entries = await db.entries.where('date').between(from, to, true, true).toArray()
      const map: Record<string, { calories: number; count: number; protein: number }> = {}
      for (const e of entries) {
        if (e.status !== 'done') continue
        const t = totals(e)
        const m = (map[e.date] ||= { calories: 0, count: 0, protein: 0 })
        m.calories += t.calories
        m.protein += t.protein
        m.count++
      }
      return map
    },
    [from, to],
    {} as Record<string, { calories: number; count: number; protein: number }>,
  )
}

export function useStreak(): number {
  return (
    useLiveQuery(
      async () => {
        const dates = new Set((await db.entries.orderBy('date').keys()) as string[])
        let d = iso()
        if (!dates.has(d)) d = addDays(d, -1)
        let n = 0
        while (dates.has(d)) {
          n++
          d = addDays(d, -1)
        }
        return n
      },
      [],
      0,
    ) || 0
  )
}

export function weighInDue(last: Weight | undefined, s: Settings, today = iso()): boolean {
  if (!last) return true
  const since = diffDays(today, last.date)
  if (since >= 7) return true
  return new Date().getDay() === s.weighInDay && since >= 3
}

export function nextWeighIn(last: Weight | undefined, s: Settings, today = iso()): string {
  // next occurrence of weigh-in day at least 4 days after the last weigh-in
  let d = today
  const minDate = last ? addDays(last.date, 4) : today
  for (let i = 0; i < 14; i++) {
    const cand = addDays(today, i)
    const wd = new Date(cand + 'T12:00').getDay()
    if (wd === s.weighInDay && cand >= minDate) return cand
  }
  return d
}
