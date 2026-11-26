import Dexie, { type Table } from 'dexie'

export type Sex = 'male' | 'female'
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'athlete'
export type GoalType = 'lose' | 'maintain' | 'gain'
export type PlanMode = 'weight' | 'calories'
export type Origin = 'homemade' | 'restaurant' | 'packaged'

export interface Profile {
  name: string
  sex: Sex
  birthday: string
  heightCm: number
  startWeightKg: number
  startDate: string
  activity: ActivityLevel
  goal: GoalType
  planMode: PlanMode
  goalWeightKg: number
  targetDate: string
  customCalories: number
}

export interface Nutrients {
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
  sugar?: number
  sodium?: number // mg
}

export interface FoodItem extends Nutrients {
  name: string
  amount?: string
}

export interface Source {
  title: string
  url: string
}

export interface Entry extends Nutrients {
  id: string
  date: string
  time: number
  name: string
  /** nutrients above are per 1 serving (unit=serving) or per 100 g (unit=g) */
  unit: 'serving' | 'g'
  quantity: number
  servingLabel?: string
  items?: FoodItem[]
  healthScore?: number
  confidence?: 'high' | 'medium' | 'low'
  notes?: string
  source: 'scan' | 'describe' | 'search' | 'manual' | 'saved'
  origin?: Origin
  restaurant?: string
  userNote?: string
  description?: string
  photo?: Blob
  sources?: Source[]
  status: 'analyzing' | 'done' | 'error'
  error?: string
  savedId?: string
}

export interface Workout {
  id: string
  date: string
  time: number
  type: string
  name: string
  minutes: number
  intensity: 'light' | 'moderate' | 'intense'
  calories: number
  inHealth: boolean
  source: 'preset' | 'manual' | 'describe'
}

export interface Weight {
  id: string
  date: string
  time: number
  kg: number
  source: 'manual' | 'health' | 'onboarding'
}

export interface HealthDay {
  date: string
  activeKcal?: number
  steps?: number
  syncedAt: number
}

export interface SavedFood extends Nutrients {
  id: string
  name: string
  unit: 'serving' | 'g'
  quantity: number
  servingLabel?: string
  items?: FoodItem[]
  healthScore?: number
  photo?: Blob
  uses: number
  lastUsed: number
}

export interface KV {
  key: string
  value: any
}

class PlateDB extends Dexie {
  entries!: Table<Entry, string>
  workouts!: Table<Workout, string>
  weights!: Table<Weight, string>
  health!: Table<HealthDay, string>
  saved!: Table<SavedFood, string>
  kv!: Table<KV, string>

  constructor() {
    super('plate')
    this.version(1).stores({
      entries: 'id, date, time, name',
      workouts: 'id, date, time',
      weights: 'id, date, time',
      health: 'date',
      saved: 'id, name, lastUsed',
      kv: 'key',
    })
  }
}

export const db = new PlateDB()

export const uid = () =>
  (crypto as any).randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)

export async function kvGet<T = any>(key: string): Promise<T | undefined> {
  return (await db.kv.get(key))?.value
}
export async function kvSet(key: string, value: any) {
  await db.kv.put({ key, value })
}

/** Total nutrients for an entry given its quantity */
export function factor(e: { unit: 'serving' | 'g'; quantity: number }): number {
  return e.unit === 'g' ? (e.quantity || 0) / 100 : e.quantity || 0
}
export function totals(e: Nutrients & { unit: 'serving' | 'g'; quantity: number }): Nutrients {
  const f = factor(e)
  return {
    calories: (e.calories || 0) * f,
    protein: (e.protein || 0) * f,
    carbs: (e.carbs || 0) * f,
    fat: (e.fat || 0) * f,
    fiber: (e.fiber || 0) * f,
    sugar: (e.sugar || 0) * f,
    sodium: (e.sodium || 0) * f,
  }
}
