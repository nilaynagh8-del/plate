export type Units = 'imperial' | 'metric'
export const KG_PER_LB = 0.45359237

export const kgToLb = (kg: number) => kg / KG_PER_LB
export const lbToKg = (lb: number) => lb * KG_PER_LB

export function weightIn(kg: number, units: Units): number {
  return units === 'imperial' ? kgToLb(kg) : kg
}
export function weightFrom(v: number, units: Units): number {
  return units === 'imperial' ? lbToKg(v) : v
}
export const weightUnit = (units: Units) => (units === 'imperial' ? 'lb' : 'kg')

export function fmtWeight(kg: number | undefined | null, units: Units, digits = 1): string {
  if (kg == null || isNaN(kg)) return '—'
  return `${round(weightIn(kg, units), digits)} ${weightUnit(units)}`
}

export function fmtHeight(cm: number, units: Units): string {
  if (units === 'metric') return `${Math.round(cm)} cm`
  const totalIn = Math.round(cm / 2.54)
  return `${Math.floor(totalIn / 12)}′ ${totalIn % 12}″`
}

export function round(n: number, digits = 0): number {
  const f = Math.pow(10, digits)
  return Math.round(n * f) / f
}

export function fmtNum(n: number | undefined | null): string {
  if (n == null || isNaN(n)) return '0'
  return Math.round(n).toLocaleString()
}

export function fmtG(n: number | undefined | null): string {
  if (n == null || isNaN(n)) return '0g'
  return n < 10 && n % 1 !== 0 ? `${round(n, 1)}g` : `${Math.round(n)}g`
}
