import { useLiveQuery } from 'dexie-react-hooks'
import { db, kvGet, kvSet } from '../db'
import type { Units } from './units'

export type Provider = 'gemini' | 'groq' | 'openrouter' | 'mistral' | 'anthropic' | 'openai'
export type Theme = 'system' | 'light' | 'dark'
export type Accent = 'ink' | 'blue' | 'green' | 'orange' | 'indigo' | 'pink'

export interface Settings {
  theme: Theme
  accent: Accent
  units: Units
  weekStart: 0 | 1
  addBurned: boolean
  addBurnedPct: number
  macroMode: 'auto' | 'custom'
  proteinPerKg: number
  fatPct: number
  split: { protein: number; carbs: number; fat: number }
  minCalories: number
  weighInDay: number
  weighInPrompt: boolean
  health: { enabled: boolean; manualInHealth: boolean; lastSync?: number }
  ai: {
    provider: Provider
    keys: Partial<Record<Provider, string>>
    models: Record<Provider, string>
    fallback: boolean
    depth: 'fast' | 'balanced' | 'thorough'
    webLookup: boolean
    savePhotos: boolean
  }
  usdaKey: string
  home: { macros: boolean; burned: boolean; streak: boolean; micros: boolean }
  lock: { enabled: boolean; pinHash?: string; salt?: string; faceId: boolean; credId?: string; autoLockMin: number }
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  accent: 'ink',
  units: 'imperial',
  weekStart: 0,
  addBurned: false,
  addBurnedPct: 75,
  macroMode: 'auto',
  proteinPerKg: 1.8,
  fatPct: 28,
  split: { protein: 30, carbs: 40, fat: 30 },
  minCalories: 0,
  weighInDay: 0,
  weighInPrompt: true,
  health: { enabled: false, manualInHealth: false },
  ai: {
    provider: 'gemini',
    keys: {},
    models: {
      gemini: 'gemini-2.5-flash',
      groq: 'meta-llama/llama-4-scout-17b-16e-instruct',
      openrouter: 'google/gemma-4-31b-it:free',
      mistral: 'mistral-small-latest',
      anthropic: 'claude-opus-5-5',
      openai: 'gpt-4o',
    },
    fallback: true,
    depth: 'balanced',
    webLookup: true,
    savePhotos: true,
  },
  usdaKey: '',
  home: { macros: true, burned: true, streak: true, micros: false },
  lock: { enabled: false, faceId: false, autoLockMin: 5 },
}

function isObj(v: any) {
  return v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Blob)
}
export function deepMerge<T>(base: T, patch: any): T {
  if (!isObj(patch)) return base
  const out: any = Array.isArray(base) ? [...(base as any)] : { ...base }
  for (const k of Object.keys(patch)) {
    out[k] = isObj(patch[k]) && isObj(out[k]) ? deepMerge(out[k], patch[k]) : patch[k]
  }
  return out
}

export async function getSettings(): Promise<Settings> {
  return deepMerge(DEFAULT_SETTINGS, (await kvGet('settings')) || {})
}

export async function updateSettings(patch: Partial<Settings> | ((s: Settings) => any)) {
  await db.transaction('rw', db.kv, async () => {
    const cur = await getSettings()
    const p = typeof patch === 'function' ? patch(cur) : patch
    const next = deepMerge(cur, p)
    await kvSet('settings', next)
    try {
      localStorage.setItem('plate-theme', next.theme)
      localStorage.setItem('plate-accent', next.accent)
    } catch {}
  })
}

export function useSettings(): Settings {
  const raw = useLiveQuery(() => kvGet('settings'), [], undefined)
  return deepMerge(DEFAULT_SETTINGS, raw || {})
}

export function minCaloriesFor(s: Settings, sex: 'male' | 'female') {
  return s.minCalories > 0 ? s.minCalories : sex === 'male' ? 1500 : 1200
}
