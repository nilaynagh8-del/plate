import { useMemo } from 'react'
import { Wheel, WheelGroup, range } from './kit'
import { kgToLb, lbToKg, type Units } from '../lib/units'

export function WeightPicker({ kg, units, onChange, min, max }: { kg: number; units: Units; onChange: (kg: number) => void; min?: number; max?: number }) {
  const imperial = units === 'imperial'
  const v = Math.round((imperial ? kgToLb(kg) : kg) * 10) / 10
  const whole = Math.floor(v)
  const dec = Math.round((v - whole) * 10) % 10
  const wholes = useMemo(() => (imperial ? range(min ?? 60, max ?? 600) : range(min ?? 25, max ?? 280)), [imperial, min, max])
  const decs = useMemo(() => range(0, 9), [])
  const set = (w: number, d: number) => {
    const val = w + d / 10
    onChange(imperial ? lbToKg(val) : val)
  }
  return (
    <WheelGroup>
      <Wheel values={wholes} value={Math.min(Math.max(whole, wholes[0]), wholes[wholes.length - 1])} onChange={(w) => set(w, dec)} width={92} align="right" />
      <Wheel values={decs} value={dec} onChange={(d) => set(whole, d)} format={(d) => `.${d}`} width={52} align="left" />
      <div className="wheel-unit">{imperial ? 'lb' : 'kg'}</div>
    </WheelGroup>
  )
}

export function HeightPicker({ cm, units, onChange }: { cm: number; units: Units; onChange: (cm: number) => void }) {
  if (units === 'metric') {
    return (
      <WheelGroup>
        <Wheel values={range(100, 230)} value={Math.round(cm)} onChange={onChange} width={100} align="right" />
        <div className="wheel-unit">cm</div>
      </WheelGroup>
    )
  }
  const total = Math.round(cm / 2.54)
  const ft = Math.min(8, Math.max(3, Math.floor(total / 12)))
  const inch = total % 12
  return (
    <WheelGroup>
      <Wheel values={range(3, 8)} value={ft} onChange={(f) => onChange((f * 12 + inch) * 2.54)} format={(f) => `${f} ft`} width={92} />
      <Wheel values={range(0, 11)} value={inch} onChange={(i) => onChange((ft * 12 + i) * 2.54)} format={(i) => `${i} in`} width={92} />
    </WheelGroup>
  )
}

export function NumberWheel({ value, onChange, values, unit, format }: { value: number; onChange: (v: number) => void; values: number[]; unit?: string; format?: (v: number) => string }) {
  const nearest = values.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a), values[0])
  return (
    <WheelGroup>
      <Wheel values={values} value={nearest} onChange={onChange} width={unit ? 120 : 160} align={unit ? 'right' : 'center'} format={format} />
      {unit && <div className="wheel-unit">{unit}</div>}
    </WheelGroup>
  )
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function DateWheels({ value, onChange, minYear, maxYear }: { value: string; onChange: (iso: string) => void; minYear: number; maxYear: number }) {
  const [y, m, d] = value.split('-').map(Number)
  const dim = new Date(y, m, 0).getDate()
  const years = useMemo(() => range(minYear, maxYear), [minYear, maxYear])
  const days = useMemo(() => range(1, dim), [dim])
  const set = (yy: number, mm: number, dd: number) => {
    const max = new Date(yy, mm, 0).getDate()
    const day = Math.min(dd, max)
    onChange(`${yy}-${String(mm).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
  }
  return (
    <WheelGroup>
      <Wheel values={range(1, 12)} value={m} onChange={(mm) => set(y, mm, d)} format={(mm) => MONTHS[mm - 1]} width={150} align="left" />
      <Wheel values={days} value={Math.min(d, dim)} onChange={(dd) => set(y, m, dd)} width={56} />
      <Wheel values={years} value={Math.min(Math.max(y, minYear), maxYear)} onChange={(yy) => set(yy, m, d)} width={84} />
    </WheelGroup>
  )
}
