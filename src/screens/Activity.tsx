import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, kvGet, uid, type Profile, type Workout } from '../db'
import { Icon } from '../ui/Icon'
import { Segmented, SheetHeader, Stepper, Switch, useUI } from '../ui/kit'
import { WeightPicker } from '../ui/pickers'
import { INTENSITY, metCalories, WORKOUTS } from '../lib/calc'
import { fmtDay, iso, tsFor } from '../lib/date'
import { fmtNum, fmtWeight, weightUnit } from '../lib/units'
import { useSettings } from '../lib/settings'
import { estimateWorkout, friendlyError, hasRecognition } from '../lib/ai'
import { recomputePlan, useLatestWeight } from '../lib/data'
import { applyHealth, parseHealth, readClipboard } from '../lib/health'
import { haptic } from '../lib/haptics'
import { NumberInput } from './Food'

type Intensity = 'light' | 'moderate' | 'intense'

/* ---------- Workouts ---------- */

export function WorkoutSheet({ date, existing, close }: { date: string; existing?: Workout; close: () => void }) {
  const ui = useUI()
  const s = useSettings()
  const latest = useLatestWeight()
  const profile = useLiveQuery(() => kvGet<Profile>('profile'), [])
  const kg = latest?.kg ?? profile?.startWeightKg ?? 80
  const [tab, setTab] = useState<'pick' | 'describe' | 'manual'>(existing?.source === 'manual' ? 'manual' : existing?.source === 'describe' ? 'describe' : 'pick')
  const [type, setType] = useState(existing?.type || 'run')
  const [intensity, setIntensity] = useState<Intensity>(existing?.intensity || 'moderate')
  const [minutes, setMinutes] = useState(existing?.minutes || 30)
  const [override, setOverride] = useState<number | null>(existing && existing.source !== 'preset' ? existing.calories : null)
  const [name, setName] = useState(existing?.name || '')
  const [desc, setDesc] = useState('')
  const [busy, setBusy] = useState(false)
  const [inHealth, setInHealth] = useState(existing?.inHealth ?? (s.health.enabled && s.health.manualInHealth))

  const w = WORKOUTS.find((x) => x.id === type) || WORKOUTS[0]
  const est = Math.round(metCalories(w.met[INTENSITY[intensity].idx], kg, minutes))
  const calories = override ?? est

  const save = async (patch: Partial<Workout>) => {
    haptic()
    const base: Workout = {
      id: existing?.id || uid(),
      date,
      time: existing?.time || tsFor(date),
      type,
      name: w.name,
      minutes,
      intensity,
      calories,
      inHealth: s.health.enabled ? inHealth : false,
      source: 'preset',
      ...patch,
    }
    await db.workouts.put(base)
    close()
    ui.toast(`${base.name} · ${fmtNum(base.calories)} kcal`, 'flame')
  }

  const describe = async () => {
    if (!desc.trim()) return
    setBusy(true)
    try {
      const r = await estimateWorkout(desc.trim())
      setBusy(false)
      await save({ type: 'other', name: r.name, minutes: r.minutes || minutes, calories: r.calories, source: 'describe' })
    } catch (e) {
      setBusy(false)
      ui.toast(friendlyError(e), 'warn')
    }
  }

  return (
    <>
      <SheetHeader title={existing ? 'Edit exercise' : 'Log exercise'} />
      <div className="sheet-body stack" style={{ gap: 16 }}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'pick', label: 'Activity' },
            { value: 'describe', label: 'Describe' },
            { value: 'manual', label: 'Manual' },
          ]}
        />

        {tab === 'pick' && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {WORKOUTS.map((x) => (
                <button
                  key={x.id}
                  onClick={() => { haptic(); setType(x.id); setOverride(null) }}
                  className="pressable"
                  style={{
                    padding: '12px 4px 10px', borderRadius: 16, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
                    background: type === x.id ? 'var(--accent)' : 'var(--card)', color: type === x.id ? 'var(--on-accent)' : 'var(--label)',
                    boxShadow: 'var(--shadow)', fontSize: 12, fontWeight: 600,
                  }}
                >
                  <Icon name={x.icon} size={24} fill={x.icon === 'bolt'} />
                  {x.name}
                </button>
              ))}
            </div>
            <div className="card tight stack" style={{ gap: 12 }}>
              <div className="row between">
                <span className="headline">Intensity</span>
              </div>
              <Segmented value={intensity} onChange={(v) => { setIntensity(v); setOverride(null) }} options={(['light', 'moderate', 'intense'] as Intensity[]).map((k) => ({ value: k, label: INTENSITY[k].label }))} />
              <div className="footnote secondary">{INTENSITY[intensity].detail}</div>
              <div className="divider" style={{ margin: 0 }} />
              <div className="row between">
                <span className="headline">Duration</span>
                <Stepper value={minutes} min={5} max={600} step={5} onChange={(v) => { setMinutes(v); setOverride(null) }} format={(v) => `${v} min`} />
              </div>
            </div>
            <div className="card row between">
              <div>
                <div className="subhead secondary">Calories burned</div>
                <div className="row" style={{ alignItems: 'baseline', gap: 6 }}>
                  <NumberInput big fit value={calories} onCommit={(v) => setOverride(Math.round(v))} />
                  <span className="subhead secondary">kcal</span>
                </div>
              </div>
              <Icon name="flame" size={30} fill style={{ color: 'var(--warn)' }} />
            </div>
            <div className="footnote tertiary" style={{ padding: '0 4px', marginTop: -6 }}>
              Estimated from MET values at {fmtWeight(kg, s.units, 0)}. Tap the number to adjust.
            </div>
          </>
        )}

        {tab === 'describe' && (
          <>
            <textarea className="field" autoFocus placeholder="e.g. 45 min upper body at the gym, then 15 min on the stair climber" value={desc} onChange={(e) => setDesc(e.target.value)} />
            {!hasRecognition(s) && (
              <div className="notice">
                <Icon name="info" size={18} />
                <span>Connect food recognition in Settings to estimate workouts from a description.</span>
              </div>
            )}
          </>
        )}

        {tab === 'manual' && (
          <div className="group">
            <div className="list-row">
              <span className="label">Name</span>
              <input className="inline" placeholder="Workout" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="list-row">
              <span className="label">Duration</span>
              <Stepper value={minutes} min={0} max={600} step={5} onChange={setMinutes} format={(v) => `${v} min`} />
            </div>
            <div className="list-row">
              <span className="label">Calories</span>
              <NumberInput value={override ?? 0} onCommit={(v) => setOverride(Math.round(v))} width={90} align="right" muted />
              <span className="secondary">kcal</span>
            </div>
          </div>
        )}

        {s.health.enabled && (
          <div className="group">
            <div className="list-row">
              <span className="label">
                Also tracked by Apple Health
                <span className="sub">Won’t be counted twice when Health data is synced</span>
              </span>
              <Switch on={inHealth} onChange={setInHealth} />
            </div>
          </div>
        )}

        {existing && (
          <button
            className="btn destructive block medium"
            onClick={async () => {
              if (await ui.confirm({ title: 'Delete this workout?', confirm: 'Delete', destructive: true })) {
                await db.workouts.delete(existing.id)
                close()
              }
            }}
          >
            <Icon name="trash" size={18} />
            Delete
          </button>
        )}
      </div>
      <div className="sheet-foot">
        {tab === 'pick' && <button className="btn primary block" onClick={() => save({})}>{existing ? 'Save' : 'Log exercise'}</button>}
        {tab === 'describe' && (
          <button className="btn primary block" disabled={!desc.trim() || busy || !hasRecognition(s)} onClick={describe}>
            {busy ? <div className="spinner" style={{ borderTopColor: 'var(--on-accent)' }} /> : 'Estimate and log'}
          </button>
        )}
        {tab === 'manual' && (
          <button className="btn primary block" disabled={!override} onClick={() => save({ type: 'other', name: name.trim() || 'Workout', calories: override || 0, source: 'manual' })}>
            {existing ? 'Save' : 'Log exercise'}
          </button>
        )}
      </div>
    </>
  )
}

/* ---------- Weigh-in ---------- */

export function WeighInSheet({ close, weekly }: { close: () => void; weekly?: boolean }) {
  const ui = useUI()
  const s = useSettings()
  const latest = useLatestWeight()
  const [kg, setKg] = useState<number | null>(null)
  const value = kg ?? latest?.kg ?? 80
  const save = async () => {
    haptic()
    const today = iso()
    const existing = await db.weights.where('date').equals(today).first()
    if (existing) await db.weights.update(existing.id, { kg: value, time: Date.now(), source: 'manual' })
    else await db.weights.add({ id: uid(), date: today, time: Date.now(), kg: value, source: 'manual' })
    const { before, after } = await recomputePlan()
    close()
    if (before && after && before.calories !== after.calories) ui.toast(`Plan updated · ${after.calories.toLocaleString()} kcal a day`, 'sync')
    else ui.toast('Weight saved', 'check')
  }
  const delta = latest ? value - latest.kg : 0
  return (
    <>
      <SheetHeader title={weekly ? 'Weekly weigh-in' : 'Log weight'} />
      <div className="sheet-body stack" style={{ gap: 8 }}>
        {weekly && (
          <div className="subhead secondary center" style={{ padding: '0 16px 6px', lineHeight: 1.4 }}>
            Step on the scale, ideally in the morning before eating. Your calorie plan updates from this.
          </div>
        )}
        <WeightPicker kg={value} units={s.units} onChange={setKg} />
        {latest && (
          <div className="footnote secondary center num">
            Last: {fmtWeight(latest.kg, s.units)} on {fmtDay(latest.date)}
            {Math.abs(delta) >= 0.05 && (
              <span style={{ color: delta < 0 ? 'var(--good)' : 'var(--label-2)', fontWeight: 600 }}>
                {' '}· {delta > 0 ? '+' : '−'}
                {fmtWeight(Math.abs(delta), s.units)}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="sheet-foot">
        <button className="btn primary block" onClick={save}>Save weight</button>
      </div>
    </>
  )
}

/* ---------- Apple Health sync ---------- */

export async function syncHealthFromClipboard(ui: ReturnType<typeof useUI>, units: 'imperial' | 'metric') {
  try {
    const text = await readClipboard()
    const h = parseHealth(text, units)
    if (!h) {
      ui.toast('Run the Plate Sync shortcut first', 'shortcut')
      return false
    }
    await applyHealth(h)
    if (h.weightKg) await recomputePlan()
    const parts = [h.activeKcal != null && `${fmtNum(h.activeKcal)} kcal`, h.steps != null && `${fmtNum(h.steps)} steps`, h.weightKg && fmtWeight(h.weightKg, units)].filter(Boolean)
    ui.toast(`Synced · ${parts.join(' · ')}`, 'heart')
    return true
  } catch {
    ui.toast('Allow paste to sync from Health', 'warn')
    return false
  }
}

export function HealthSetup() {
  const s = useSettings()
  const unit = weightUnit(s.units)
  const steps = [
    ['Open the Shortcuts app and tap +', 'Name the shortcut “Plate Sync”.'],
    ['Add “Find Health Samples”', 'Type: Active Energy. Add filter: Start Date is Today. Then add “Calculate Statistics” → Sum.'],
    ['Add “Find Health Samples” again', 'Type: Steps, Start Date is Today, then “Calculate Statistics” → Sum.'],
    ['Optional: add your weight', `“Find Health Samples” → Weight, sort by Start Date, Latest First, limit 1.`],
    ['Add a “Text” action', `Type: plate active=[Sum 1] steps=[Sum 2] weight=[Weight]${unit}, inserting each result as a variable.`],
    ['Add “Copy to Clipboard”', 'That’s the last action. Don’t add “Open URL”: it opens Safari, which can’t see the data in your Home Screen app.'],
    ['Sync', 'Run the shortcut, open Plate from your Home Screen and tap Sync. Add it to Automations (e.g. every evening) to make it routine.'],
  ]
  return (
    <div className="stack" style={{ gap: 0 }}>
      {steps.map(([t, d], i) => (
        <div key={i} className="row gap-12" style={{ alignItems: 'flex-start', padding: '10px 0' }}>
          <span className="badge" style={{ background: 'var(--health)', color: '#fff', marginTop: 1 }}>{i + 1}</span>
          <div className="grow">
            <div className="headline" style={{ fontSize: 16 }}>{t}</div>
            <div className="footnote secondary" style={{ marginTop: 3, lineHeight: 1.42 }}>{d}</div>
          </div>
        </div>
      ))}
    </div>
  )
}

export function useHealthToday(date: string) {
  return useLiveQuery(() => db.health.get(date), [date])
}

