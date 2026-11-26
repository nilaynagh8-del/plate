import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { kvGet, kvSet, type ActivityLevel, type GoalType, type Profile, type Sex } from '../db'
import { Icon } from '../ui/Icon'
import { Group, Page, Row, Segmented, SheetHeader, ToggleRow, useNav, useUI } from '../ui/kit'
import { DateWheels, HeightPicker, NumberWheel, WeightPicker } from '../ui/pickers'
import { range } from '../ui/kit'
import { ACTIVITY } from '../lib/calc'
import { addDays, ageFrom, diffDays, fmtLong, iso, WEEKDAYS } from '../lib/date'
import { fmtHeight, fmtNum, fmtWeight } from '../lib/units'
import { updateSettings, useSettings, type Accent, type Provider, type Settings } from '../lib/settings'
import { recomputePlan, useLatestWeight, usePlan } from '../lib/data'
import { PROVIDER_ORDER, PROVIDERS, providerChain } from '../lib/ai'
import { biometricsAvailable, registerBiometric } from '../lib/auth'
import { eraseAll, exportBackup, importBackup, shareOrDownload } from '../lib/backup'
import { haptic } from '../lib/haptics'
import { PasscodeSetup } from './Lock'
import { RecognitionForm } from './Recognition'
import { HealthSetup, syncHealthFromClipboard } from './Activity'

const C = {
  red: '#ff3b30',
  orange: '#ff9500',
  yellow: '#ffcc00',
  green: '#34c759',
  teal: '#30b0c7',
  blue: '#007aff',
  indigo: '#5856d6',
  purple: '#af52de',
  pink: '#ff2d55',
  gray: '#8e8e93',
  ink: '#1c1c1e',
}

async function updateProfile(p: Partial<Profile>) {
  const cur = await kvGet<Profile>('profile')
  if (!cur) return
  await kvSet('profile', { ...cur, ...p })
  await recomputePlan()
}

async function updateAndReplan(p: Partial<Settings>) {
  await updateSettings(p)
  await recomputePlan()
}

function useProfile() {
  return useLiveQuery(() => kvGet<Profile>('profile'), [])
}

/* ---------- reusable picker sheet ---------- */
function PickerSheet({ title, children, onSave, close }: { title: string; children: ReactNode; onSave: () => void; close: () => void }) {
  return (
    <>
      <SheetHeader title={title} />
      <div className="sheet-body">{children}</div>
      <div className="sheet-foot">
        <button
          className="btn primary block"
          onClick={() => {
            haptic()
            onSave()
            close()
          }}
        >
          Save
        </button>
      </div>
    </>
  )
}

function useEditor() {
  const ui = useUI()
  const s = useSettings()
  return {
    weight: (title: string, kg: number, save: (kg: number) => void) => {
      let v = kg
      ui.openSheet((c) => (
        <PickerSheet title={title} close={c} onSave={() => save(v)}>
          <Stateful init={kg} render={(val, set) => <WeightPicker kg={val} units={s.units} onChange={(x) => { set(x); v = x }} />} />
        </PickerSheet>
      ))
    },
    height: (cm: number, save: (cm: number) => void) => {
      let v = cm
      ui.openSheet((c) => (
        <PickerSheet title="Height" close={c} onSave={() => save(v)}>
          <Stateful init={cm} render={(val, set) => <HeightPicker cm={val} units={s.units} onChange={(x) => { set(x); v = x }} />} />
        </PickerSheet>
      ))
    },
    date: (title: string, value: string, minYear: number, maxYear: number, save: (d: string) => void) => {
      let v = value
      ui.openSheet((c) => (
        <PickerSheet title={title} close={c} onSave={() => save(v)}>
          <Stateful init={value} render={(val, set) => <DateWheels value={val} minYear={minYear} maxYear={maxYear} onChange={(x) => { set(x); v = x }} />} />
        </PickerSheet>
      ))
    },
    number: (title: string, value: number, values: number[], unit: string, save: (n: number) => void) => {
      let v = value
      ui.openSheet((c) => (
        <PickerSheet title={title} close={c} onSave={() => save(v)}>
          <Stateful init={value} render={(val, set) => <NumberWheel value={val} values={values} unit={unit} format={(x) => x.toLocaleString()} onChange={(x) => { set(x); v = x }} />} />
        </PickerSheet>
      ))
    },
  }
}

function Stateful<T>({ init, render }: { init: T; render: (v: T, set: (v: T) => void) => ReactNode }) {
  const [v, setV] = useState(init)
  return <>{render(v, setV)}</>
}

/* ================= Root ================= */

export function SettingsRoot() {
  const nav = useNav()
  const ui = useUI()
  const s = useSettings()
  const profile = useProfile()
  const plan = usePlan()
  const latest = useLatestWeight()
  const fileRef = useRef<HTMLInputElement>(null)
  const [usage, setUsage] = useState<string>('')

  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => {
      if (e.usage != null) setUsage(e.usage > 1e6 ? `${(e.usage / 1e6).toFixed(1)} MB` : `${Math.round(e.usage / 1e3)} KB`)
    })
  }, [])

  if (!profile) return <div className="screen" />
  const initials = profile.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()

  const doExport = async () => {
    const blob = await exportBackup()
    await shareOrDownload(blob, `plate-backup-${iso()}.json`)
  }
  const doImport = async (f?: File) => {
    if (!f) return
    if (!(await ui.confirm({ title: 'Replace all data with this backup?', message: 'Your current data on this device will be overwritten.', confirm: 'Restore backup', destructive: true }))) return
    try {
      await importBackup(f)
      ui.toast('Backup restored', 'check')
      setTimeout(() => location.reload(), 600)
    } catch (e: any) {
      ui.toast(e?.message || 'Import failed', 'warn')
    }
  }
  const doErase = async () => {
    if (!(await ui.confirm({ title: 'Erase everything?', message: 'Your profile, food log, weights and settings will be permanently deleted from this device. This can’t be undone.', confirm: 'Erase all data', destructive: true }))) return
    await eraseAll()
    location.reload()
  }

  return (
    <div className="screen">
      <div className="large-title" style={{ marginTop: 10 }}>Settings</div>

      <button className="card row gap-16 pressable" style={{ width: '100%', textAlign: 'left' }} onClick={() => nav.push(<PersonalPage />)}>
        <div style={{ width: 60, height: 60, borderRadius: '50%', background: 'var(--accent)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, fontWeight: 700 }}>
          {initials || <Icon name="person" />}
        </div>
        <div className="grow">
          <div className="title-3">{profile.name}</div>
          <div className="footnote secondary" style={{ marginTop: 3 }}>
            {ageFrom(profile.birthday)} yrs · {fmtHeight(profile.heightCm, s.units)} · {fmtWeight(latest?.kg ?? profile.startWeightKg, s.units, 1)}
          </div>
        </div>
        <Icon name="chev-r" size={16} stroke={2.4} style={{ color: 'var(--label-3)' }} />
      </button>

      <Group header="Plan">
        <Row icon="flame" iconBg={C.orange} label="Goal & calories" value={plan ? `${fmtNum(plan.calories)} kcal` : ''} onClick={() => nav.push(<GoalsPage />)} />
        <Row icon="bolt" iconBg={C.red} label="Macros" value={plan ? `${plan.protein}P · ${plan.carbs}C · ${plan.fat}F` : ''} onClick={() => nav.push(<MacrosPage />)} />
        <Row icon="run" iconBg={C.green} label="Exercise calories" value={s.addBurned ? `${s.addBurnedPct}% added` : 'Off'} onClick={() => nav.push(<ExercisePage />)} />
        <Row icon="scale" iconBg={C.teal} label="Weekly weigh-in" value={WEEKDAYS[s.weighInDay]} onClick={() => nav.push(<WeighInPage />)} />
      </Group>

      <Group header="Tracking">
        <Row icon="camera" iconBg={C.gray} label="Food recognition" value={recognitionSummary(s)} onClick={() => nav.push(<RecognitionPage />)} />
        <Row icon="heart" iconBg={C.pink} label="Apple Health" value={s.health.enabled ? 'On' : 'Off'} onClick={() => nav.push(<HealthPage />)} />
        <Row icon="search" iconBg={C.blue} label="Food database" value={s.usdaKey ? 'Own key' : 'Default'} onClick={() => nav.push(<DatabasePage />)} />
      </Group>

      <Group header="Appearance">
        <div className="list-row has-icon">
          <span className="row-icon" style={{ background: C.indigo }}>
            <Icon name="moon" size={18} stroke={2.1} />
          </span>
          <span className="label">Theme</span>
          <Segmented
            value={s.theme}
            onChange={(t) => updateSettings({ theme: t })}
            options={[{ value: 'system', label: 'Auto' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]}
            style={{ width: 190 }}
          />
        </div>
        <div className="list-row has-icon">
          <span className="row-icon" style={{ background: C.purple }}>
            <Icon name="palette" size={18} stroke={2.1} />
          </span>
          <span className="label">Accent</span>
          <div className="row gap-12" style={{ marginRight: 4 }}>
            {(
              [
                ['ink', 'var(--label)'],
                ['blue', '#007aff'],
                ['green', '#28b14c'],
                ['orange', '#f2730a'],
                ['indigo', '#5856d6'],
                ['pink', '#e8336d'],
              ] as [Accent, string][]
            ).map(([a, c]) => (
              <button key={a} className={`swatch ${s.accent === a ? 'on' : ''}`} style={{ background: c, width: 24, height: 24 }} onClick={() => { haptic(); updateSettings({ accent: a }) }} aria-label={a} />
            ))}
          </div>
        </div>
        <div className="list-row has-icon">
          <span className="row-icon" style={{ background: C.gray }}>
            <Icon name="ruler" size={18} stroke={2.1} />
          </span>
          <span className="label">Units</span>
          <Segmented value={s.units} onChange={(u) => updateSettings({ units: u })} options={[{ value: 'imperial', label: 'lb, ft' }, { value: 'metric', label: 'kg, cm' }]} style={{ width: 150 }} />
        </div>
        <div className="list-row has-icon">
          <span className="row-icon" style={{ background: C.red }}>
            <Icon name="calendar" size={18} stroke={2.1} />
          </span>
          <span className="label">Week starts</span>
          <Segmented value={s.weekStart} onChange={(w) => updateSettings({ weekStart: w })} options={[{ value: 0, label: 'Sun' }, { value: 1, label: 'Mon' }]} style={{ width: 110 }} />
        </div>
        <Row icon="home" iconBg={C.blue} label="Home screen" onClick={() => nav.push(<HomeLayoutPage />)} />
      </Group>

      <Group header="Sign-in & security">
        <Row icon="lock" iconBg={C.gray} label="Passcode & Face ID" value={s.lock.enabled ? (s.lock.faceId ? 'Face ID' : 'Passcode') : 'Off'} onClick={() => nav.push(<SecurityPage />)} />
      </Group>

      <Group header="Data" footer={`Everything is stored only on this device${usage ? ` (${usage})` : ''}. Export a backup now and then so you can restore it if you switch phones.`}>
        <Row icon="share" iconBg={C.blue} label="Export backup" onClick={doExport} chevron={false} />
        <Row icon="download" iconBg={C.green} label="Restore from backup" onClick={() => fileRef.current?.click()} chevron={false} />
        <Row icon="trash" iconBg={C.red} label="Erase all data" className="destructive" onClick={doErase} chevron={false} />
      </Group>
      <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => doImport(e.target.files?.[0])} />

      <div className="center footnote tertiary" style={{ marginTop: 28 }}>
        Plate 1.0 · Private by design
        <br />
        Estimates are not medical advice.
      </div>
    </div>
  )
}

/* ================= Personal ================= */

function PersonalPage() {
  const s = useSettings()
  const p = useProfile()
  const ed = useEditor()
  const ui = useUI()
  const [name, setName] = useState(p?.name || '')
  useEffect(() => {
    if (p) setName(p.name)
  }, [p?.name])
  if (!p) return null
  return (
    <Page title="Personal details" back="Settings">
      <Group header="Profile">
        <div className="list-row">
          <span className="label">Name</span>
          <input className="inline" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && updateProfile({ name: name.trim() })} />
        </div>
        <div className="list-row">
          <span className="label">Sex</span>
          <Segmented value={p.sex} onChange={(v: Sex) => updateProfile({ sex: v })} options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} style={{ width: 160 }} />
        </div>
        <Row label="Birthday" value={`${fmtLong(p.birthday)} (${ageFrom(p.birthday)})`} onClick={() => ed.date('Birthday', p.birthday, 1930, new Date().getFullYear() - 13, (d) => updateProfile({ birthday: d }))} />
        <Row label="Height" value={fmtHeight(p.heightCm, s.units)} onClick={() => ed.height(p.heightCm, (cm) => updateProfile({ heightCm: cm }))} />
        <Row label="Starting weight" value={fmtWeight(p.startWeightKg, s.units)} onClick={() => ed.weight('Starting weight', p.startWeightKg, (kg) => updateProfile({ startWeightKg: kg }))} />
      </Group>
      <Group header="Activity level" footer="Your typical week, not counting logged workouts if you add exercise calories back.">
        {(Object.keys(ACTIVITY) as ActivityLevel[]).map((k) => (
          <Row
            key={k}
            label={ACTIVITY[k].label}
            sub={ACTIVITY[k].detail}
            chevron={false}
            onClick={() => {
              haptic()
              updateProfile({ activity: k })
              ui.toast('Plan updated', 'sync')
            }}
            right={p.activity === k ? <Icon name="check" size={20} stroke={2.8} style={{ color: 'var(--accent)' }} /> : undefined}
          />
        ))}
      </Group>
    </Page>
  )
}

/* ================= Goals ================= */

function GoalsPage() {
  const s = useSettings()
  const p = useProfile()
  const plan = usePlan()
  const latest = useLatestWeight()
  const ed = useEditor()
  if (!p) return null
  const today = iso()
  const cur = latest?.kg ?? p.startWeightKg
  return (
    <Page title="Goal & calories" back="Settings">
      {plan && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="subhead secondary">Daily target</div>
          <div className="round num" style={{ fontSize: 40, fontWeight: 700, letterSpacing: '-0.03em' }}>
            {fmtNum(plan.calories)}
            <span style={{ fontSize: 18, fontWeight: 600, marginLeft: 6 }}>kcal</span>
          </div>
          <div className="footnote secondary" style={{ marginTop: 6, lineHeight: 1.45 }}>
            Maintenance {fmtNum(plan.tdee)} kcal · BMR {fmtNum(plan.bmr)} kcal
            {plan.dailyDelta !== 0 && ` · ${plan.dailyDelta < 0 ? 'deficit' : 'surplus'} ${fmtNum(Math.abs(plan.dailyDelta))}`}
            <br />
            Updated {fmtLong(plan.computedFor)} at {fmtWeight(plan.weightKg, s.units)}
            {plan.projectedDate && ` · goal by ${fmtLong(plan.projectedDate)}`}
          </div>
          {plan.warnings.map((w) => (
            <div key={w} className="notice" style={{ marginTop: 12 }}>
              <Icon name="info" size={18} />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      <Group header="Goal">
        <div className="list-row">
          <Segmented
            value={p.goal}
            onChange={(g: GoalType) => updateProfile({ goal: g, goalWeightKg: g === 'maintain' ? cur : g === 'lose' && p.goalWeightKg >= cur ? cur * 0.9 : g === 'gain' && p.goalWeightKg <= cur ? cur * 1.05 : p.goalWeightKg })}
            options={[{ value: 'lose', label: 'Lose' }, { value: 'maintain', label: 'Maintain' }, { value: 'gain', label: 'Gain' }]}
            style={{ flex: 1, margin: '10px 0' }}
          />
        </div>
        <div className="list-row">
          <span className="label">Set target by</span>
          <Segmented value={p.planMode} onChange={(m) => updateProfile({ planMode: m })} options={[{ value: 'weight', label: p.goal === 'maintain' ? 'Auto' : 'Goal weight' }, { value: 'calories', label: 'Calories' }]} style={{ width: 200 }} />
        </div>
      </Group>

      {p.planMode === 'weight' && p.goal !== 'maintain' && (
        <Group footer={`About ${diffDays(p.targetDate, today)} days away. Your daily calories are recalculated at every weigh-in.`}>
          <Row label="Goal weight" value={fmtWeight(p.goalWeightKg, s.units)} onClick={() => ed.weight('Goal weight', p.goalWeightKg, (kg) => updateProfile({ goalWeightKg: kg }))} />
          <Row label="Target date" value={fmtLong(p.targetDate)} onClick={() => ed.date('Target date', p.targetDate, new Date().getFullYear(), new Date().getFullYear() + 5, (d) => updateProfile({ targetDate: d < addDays(today, 14) ? addDays(today, 14) : d }))} />
        </Group>
      )}
      {p.planMode === 'calories' && (
        <Group>
          <Row label="Daily calories" value={`${fmtNum(p.customCalories)} kcal`} onClick={() => ed.number('Daily calories', p.customCalories, range(1000, 5000, 10), 'kcal', (n) => updateProfile({ customCalories: n }))} />
          {p.goal !== 'maintain' && <Row label="Goal weight" value={fmtWeight(p.goalWeightKg, s.units)} onClick={() => ed.weight('Goal weight', p.goalWeightKg, (kg) => updateProfile({ goalWeightKg: kg }))} />}
        </Group>
      )}

      <Group header="Safety" footer="The plan never goes below this, no matter how close the target date is.">
        <Row
          label="Minimum calories"
          value={s.minCalories ? `${fmtNum(s.minCalories)} kcal` : `Auto (${p.sex === 'male' ? '1,500' : '1,200'})`}
          onClick={() => ed.number('Minimum calories', s.minCalories || (p.sex === 'male' ? 1500 : 1200), range(800, 2500, 50), 'kcal', (n) => updateAndReplan({ minCalories: n }))}
        />
      </Group>
    </Page>
  )
}

/* ================= Macros ================= */

function MacrosPage() {
  const s = useSettings()
  const plan = usePlan()
  const set = (p: Partial<Settings>) => updateAndReplan(p)
  const total = s.split.protein + s.split.carbs + s.split.fat
  return (
    <Page title="Macros" back="Settings">
      {plan && (
        <div className="card row" style={{ marginTop: 14, justifyContent: 'space-around' }}>
          {[
            ['Protein', plan.protein, 'var(--protein)'],
            ['Carbs', plan.carbs, 'var(--carbs)'],
            ['Fat', plan.fat, 'var(--fat)'],
          ].map(([l, v, c]) => (
            <div key={l as string} className="center">
              <div className="title-2 round num">{v as number}g</div>
              <div className="row gap-6 footnote secondary" style={{ justifyContent: 'center' }}>
                <span className="dot" style={{ background: c as string }} />
                {l}
              </div>
            </div>
          ))}
        </div>
      )}
      <Group header="Method">
        <div className="list-row">
          <Segmented value={s.macroMode} onChange={(m) => set({ macroMode: m })} options={[{ value: 'auto', label: 'Recommended' }, { value: 'custom', label: 'Custom split' }]} style={{ flex: 1, margin: '10px 0' }} />
        </div>
      </Group>
      {s.macroMode === 'auto' ? (
        <Group footer="Protein is set per kilogram of goal body weight to help keep muscle while losing fat. The rest goes to carbs.">
          <SliderRow label="Protein" value={s.proteinPerKg} min={1.2} max={2.6} step={0.1} format={(v) => `${v.toFixed(1)} g/kg`} onChange={(v) => set({ proteinPerKg: v })} />
          <SliderRow label="Fat" value={s.fatPct} min={20} max={40} step={1} format={(v) => `${v}% of calories`} onChange={(v) => set({ fatPct: v })} />
        </Group>
      ) : (
        <Group footer={total === 100 ? 'Percent of daily calories.' : `Adds up to ${total}%. It will be scaled to 100%.`}>
          <SliderRow label="Protein" value={s.split.protein} min={10} max={60} step={1} format={(v) => `${v}%`} onChange={(v) => set({ split: { ...s.split, protein: v } })} />
          <SliderRow label="Carbs" value={s.split.carbs} min={5} max={70} step={1} format={(v) => `${v}%`} onChange={(v) => set({ split: { ...s.split, carbs: v } })} />
          <SliderRow label="Fat" value={s.split.fat} min={10} max={60} step={1} format={(v) => `${v}%`} onChange={(v) => set({ split: { ...s.split, fat: v } })} />
        </Group>
      )}
    </Page>
  )
}

function SliderRow({ label, value, min, max, step, format, onChange }: { label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <div className="list-row" style={{ flexDirection: 'column', alignItems: 'stretch', padding: '12px 16px', gap: 4 }}>
      <div className="row between">
        <span>{label}</span>
        <span className="secondary num">{format(v)}</span>
      </div>
      <input
        type="range"
        className="slider"
        min={min}
        max={max}
        step={step}
        value={v}
        style={{ ['--p' as any]: `${((v - min) / (max - min)) * 100}%` }}
        onChange={(e) => setV(parseFloat(e.target.value))}
        onPointerUp={() => onChange(v)}
        onTouchEnd={() => onChange(v)}
        onKeyUp={() => onChange(v)}
      />
    </div>
  )
}

/* ================= Exercise ================= */

function ExercisePage() {
  const s = useSettings()
  return (
    <Page title="Exercise calories" back="Settings">
      <Group
        header="Budget"
        footer={
          s.addBurned
            ? 'Your base target now assumes a sedentary day, and calories you burn are added on top. Trackers tend to overestimate, so adding back part of it is safer.'
            : 'Your target already includes your activity level. Workouts are still logged and shown, but don’t change how much you can eat.'
        }
      >
        <ToggleRow label="Add burned calories to my budget" on={s.addBurned} onChange={(v) => updateAndReplan({ addBurned: v })} />
        {s.addBurned && <SliderRow label="Amount added back" value={s.addBurnedPct} min={25} max={100} step={5} format={(v) => `${v}%`} onChange={(v) => updateSettings({ addBurnedPct: v })} />}
      </Group>
    </Page>
  )
}

/* ================= Weigh-in ================= */

function WeighInPage() {
  const s = useSettings()
  return (
    <Page title="Weekly weigh-in" back="Settings">
      <Group header="Day" footer="Weigh in on the same day each week, in the morning. Your calorie target is recalculated from each new weight.">
        {WEEKDAYS.map((w, i) => (
          <Row key={w} label={w} chevron={false} onClick={() => { haptic(); updateSettings({ weighInDay: i }) }} right={s.weighInDay === i ? <Icon name="check" size={20} stroke={2.8} style={{ color: 'var(--accent)' }} /> : undefined} />
        ))}
      </Group>
      <Group>
        <ToggleRow label="Ask me when it’s time" sub="Opens the weigh-in once on the day it’s due" on={s.weighInPrompt} onChange={(v) => updateSettings({ weighInPrompt: v })} />
      </Group>
    </Page>
  )
}

/* ================= Recognition ================= */

function RecognitionPage() {
  const s = useSettings()
  const ui = useUI()
  const connected = PROVIDER_ORDER.filter((p) => s.ai.keys[p])
  const chain = providerChain(s)
  const chooseModel = (p: Provider) => {
    let models: string[] = []
    try {
      models = JSON.parse(localStorage.getItem(`plate-models-${p}`) || '[]')
    } catch {}
    ui.openSheet(
      (c) => (
        <>
          <SheetHeader title={`${PROVIDERS[p].name} model`} />
          <div className="sheet-body">
            <div className="group">
              {(models.length ? models : [s.ai.models[p]]).map((m) => (
                <Row
                  key={m}
                  label={m}
                  chevron={false}
                  onClick={() => {
                    updateSettings({ ai: { models: { [p]: m } } as any })
                    c()
                  }}
                  right={s.ai.models[p] === m ? <Icon name="check" size={20} stroke={2.8} style={{ color: 'var(--accent)' }} /> : undefined}
                />
              ))}
            </div>
          </div>
        </>
      ),
      { full: models.length > 8 },
    )
  }
  return (
    <Page title="Food recognition" back="Settings">
      <RecognitionForm s={s} />
      {!!connected.length && (
        <>
          <Group
            header="Order"
            footer={
              s.ai.fallback
                ? `Tries ${chain.map((p) => PROVIDERS[p].name).join(', then ')}.`
                : `Only ${PROVIDERS[chain[0]].name} is used.`
            }
          >
            <ToggleRow label="Switch services automatically" sub="When one is out of free requests for the day" on={s.ai.fallback} onChange={(v) => updateSettings({ ai: { fallback: v } as any })} />
          </Group>
          <Group header="Models">
            {connected.map((p) => (
              <Row key={p} label={PROVIDERS[p].name} value={s.ai.models[p]} onClick={() => chooseModel(p)} />
            ))}
          </Group>
          {s.ai.keys.anthropic && (
            <Group footer="Claude only. Thorough is slower and costs more.">
              <div className="list-row">
                <span className="label">Detail</span>
                <Segmented value={s.ai.depth} onChange={(d) => updateSettings({ ai: { depth: d } as any })} options={[{ value: 'fast', label: 'Fast' }, { value: 'balanced', label: 'Balanced' }, { value: 'thorough', label: 'Thorough' }]} style={{ width: 230 }} />
              </div>
            </Group>
          )}
          <Group footer="With Gemini or Claude, restaurant and packaged meals are checked against official nutrition info online.">
            <ToggleRow label="Look up restaurant nutrition" on={s.ai.webLookup} onChange={(v) => updateSettings({ ai: { webLookup: v } as any })} />
            <ToggleRow label="Keep meal photos" sub="Stored on this device only" on={s.ai.savePhotos} onChange={(v) => updateSettings({ ai: { savePhotos: v } as any })} />
          </Group>
        </>
      )}
    </Page>
  )
}

/* ================= Health ================= */

function HealthPage() {
  const s = useSettings()
  const ui = useUI()
  return (
    <Page title="Apple Health" back="Settings">
      <div className="card row gap-12" style={{ marginTop: 14 }}>
        <span className="row-icon" style={{ background: C.pink, width: 44, height: 44, borderRadius: 12 }}>
          <Icon name="heart" size={24} fill />
        </span>
        <div className="footnote secondary grow" style={{ lineHeight: 1.45 }}>
          Web apps can’t read Health directly, so Plate uses a Shortcut on your iPhone to bring in today’s active calories, steps and weight. Nothing goes through a server.
        </div>
      </div>
      <Group>
        <ToggleRow label="Use Apple Health data" on={s.health.enabled} onChange={(v) => updateSettings({ health: { enabled: v } as any })} />
        {s.health.enabled && <ToggleRow label="Manual workouts are in Health" sub="Default for new workouts, to avoid double counting" on={s.health.manualInHealth} onChange={(v) => updateSettings({ health: { manualInHealth: v } as any })} />}
        {s.health.enabled && (
          <Row
            label="Sync now"
            sub={s.health.lastSync ? `Last synced ${new Date(s.health.lastSync).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Reads what the shortcut copied'}
            className="accent"
            chevron={false}
            onClick={() => syncHealthFromClipboard(ui, s.units)}
          />
        )}
      </Group>
      <div className="section-title">Set up the shortcut</div>
      <div className="card">
        <HealthSetup />
      </div>
    </Page>
  )
}

/* ================= Database ================= */

function DatabasePage() {
  const s = useSettings()
  const [k, setK] = useState(s.usdaKey)
  return (
    <Page title="Food database" back="Settings">
      <Group header="USDA FoodData Central" footer={<>Search works without a key on a shared, rate-limited demo key. A free personal key from <a href="https://fdc.nal.usda.gov/api-key-signup" target="_blank" rel="noreferrer">api.data.gov</a> removes the limit.</>}>
        <div className="list-row">
          <span className="label">API key</span>
          <input className="inline" placeholder="Optional" value={k} onChange={(e) => setK(e.target.value)} onBlur={() => updateSettings({ usdaKey: k.trim() })} autoCapitalize="off" spellCheck={false} />
        </div>
      </Group>
      <Group header="Open Food Facts" footer="Branded and packaged products. No key needed.">
        <Row label="Status" value="Always on" chevron={false} />
      </Group>
    </Page>
  )
}

/* ================= Home layout ================= */

function HomeLayoutPage() {
  const s = useSettings()
  const h = (k: keyof Settings['home']) => (v: boolean) => updateSettings({ home: { [k]: v } as any })
  return (
    <Page title="Home screen" back="Settings">
      <Group header="Show">
        <ToggleRow label="Macros" on={s.home.macros} onChange={h('macros')} />
        <ToggleRow label="Fiber, sugar & sodium" on={s.home.micros} onChange={h('micros')} />
        <ToggleRow label="Calories burned" on={s.home.burned} onChange={h('burned')} />
        <ToggleRow label="Streak" on={s.home.streak} onChange={h('streak')} />
      </Group>
    </Page>
  )
}

/* ================= Security ================= */

function SecurityPage() {
  const s = useSettings()
  const ui = useUI()
  const [bio, setBio] = useState(false)
  useEffect(() => {
    biometricsAvailable().then(setBio)
  }, [])
  const setPass = () =>
    ui.openSheet(
      (c) => (
        <PasscodeSetup
          close={c}
          onDone={async (pinHash, salt) => {
            await updateSettings({ lock: { enabled: true, pinHash, salt } as any })
            ui.toast('Passcode set', 'lock')
          }}
        />
      ),
      { full: true },
    )
  const toggleFace = async (v: boolean) => {
    if (!v) return updateSettings({ lock: { faceId: false } as any })
    try {
      const credId = await registerBiometric('Plate')
      await updateSettings({ lock: { faceId: true, credId } as any })
    } catch {
      ui.toast('Face ID wasn’t set up')
    }
  }
  return (
    <Page title="Passcode & Face ID" back="Settings">
      <Group footer="Your account lives only on this device. The passcode is stored as a salted hash.">
        <ToggleRow
          label="Require passcode"
          on={s.lock.enabled}
          onChange={async (v) => {
            if (v) setPass()
            else if (await ui.confirm({ title: 'Turn off the passcode?', confirm: 'Turn off', destructive: true })) updateSettings({ lock: { enabled: false, faceId: false, pinHash: undefined, salt: undefined } as any })
          }}
        />
        {s.lock.enabled && <Row label="Change passcode" className="accent" chevron={false} onClick={setPass} />}
      </Group>
      {s.lock.enabled && (
        <>
          {bio && (
            <Group>
              <ToggleRow label="Unlock with Face ID" on={s.lock.faceId} onChange={toggleFace} />
            </Group>
          )}
          <Group header="Lock after leaving the app">
            {[0, 1, 5, 15, 60].map((m) => (
              <Row key={m} label={m === 0 ? 'Immediately' : m === 60 ? '1 hour' : `${m} minute${m > 1 ? 's' : ''}`} chevron={false} onClick={() => updateSettings({ lock: { autoLockMin: m } as any })} right={s.lock.autoLockMin === m ? <Icon name="check" size={20} stroke={2.8} style={{ color: 'var(--accent)' }} /> : undefined} />
            ))}
          </Group>
        </>
      )}
    </Page>
  )
}

export function openRecognition(nav: ReturnType<typeof useNav>) {
  nav.push(<RecognitionPage />)
}
export { RecognitionPage }

function recognitionSummary(s: Settings) {
  const chain = providerChain(s)
  if (!chain.length) return 'Not set up'
  return chain.length > 1 ? `${PROVIDERS[chain[0]].name} +${chain.length - 1}` : PROVIDERS[chain[0]].name
}
