import { db, uid } from '../db'
import { iso, tsFor } from './date'
import { lbToKg } from './units'
import { updateSettings } from './settings'

/**
 * Apple Health can't be read by a web app directly. A small iOS Shortcut reads today's
 * Active Energy / Steps / Weight from Health and copies a line like
 *   plate active=512 steps=8421 weight=182.4lb
 * to the clipboard. The app reads it on "Sync".
 */
export interface HealthImport {
  date: string
  activeKcal?: number
  steps?: number
  weightKg?: number
}

export function parseHealth(text: string, fallbackUnits: 'imperial' | 'metric'): HealthImport | null {
  const t = text.trim().replace(/,(?=\d{3}\b)/g, '')
  if (!t) return null
  const pick = (re: RegExp) => {
    const m = t.match(re)
    return m ? parseFloat(m[1]) : undefined
  }
  const out: HealthImport = { date: iso() }
  const date = t.match(/date\s*[=:]\s*(\d{4}-\d{2}-\d{2})/i)
  if (date) out.date = date[1]
  out.activeKcal = pick(/(?:active|energy|move|kcal)\w*\s*[=:]\s*([\d.]+)/i)
  out.steps = pick(/steps?\s*[=:]\s*([\d.]+)/i)
  const w = t.match(/weight\s*[=:]\s*([\d.]+)\s*(kg|lb|lbs)?/i)
  if (w) {
    const v = parseFloat(w[1])
    const unit = w[2]?.toLowerCase() || (fallbackUnits === 'imperial' ? 'lb' : 'kg')
    out.weightKg = unit.startsWith('lb') ? lbToKg(v) : v
  }
  // A bare number is treated as active energy
  if (out.activeKcal == null && out.steps == null && out.weightKg == null) {
    const bare = t.match(/^([\d.]+)$/)
    if (bare) out.activeKcal = parseFloat(bare[1])
    else return null
  }
  return out
}

export async function applyHealth(h: HealthImport) {
  const prev = await db.health.get(h.date)
  await db.health.put({
    date: h.date,
    activeKcal: h.activeKcal != null ? Math.round(h.activeKcal) : prev?.activeKcal,
    steps: h.steps != null ? Math.round(h.steps) : prev?.steps,
    syncedAt: Date.now(),
  })
  if (h.weightKg && h.weightKg > 20) {
    const existing = await db.weights.where('date').equals(h.date).first()
    if (!existing || Math.abs(existing.kg - h.weightKg) > 0.05) {
      if (existing?.source === 'health') await db.weights.update(existing.id, { kg: h.weightKg, time: Date.now() })
      else if (!existing) await db.weights.add({ id: uid(), date: h.date, time: tsFor(h.date), kg: h.weightKg, source: 'health' })
    }
  }
  await updateSettings({ health: { lastSync: Date.now() } as any })
}

export async function readClipboard(): Promise<string> {
  if (!navigator.clipboard?.readText) throw new Error('Clipboard access isn’t available here.')
  return navigator.clipboard.readText()
}
