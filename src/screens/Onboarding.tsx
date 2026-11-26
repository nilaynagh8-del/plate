import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { db, kvSet, uid, type ActivityLevel, type GoalType, type PlanMode, type Profile, type Sex } from '../db'
import { Icon, Logo } from '../ui/Icon'
import { Ring, Segmented, spring, useUI } from '../ui/kit'
import { DateWheels, HeightPicker, NumberWheel, WeightPicker } from '../ui/pickers'
import { ACTIVITY, computePlan, type Plan } from '../lib/calc'
import { addDays, ageFrom, diffDays, fmtLong, iso, WEEKDAYS } from '../lib/date'
import { fmtWeight, kgToLb, round, weightUnit, type Units } from '../lib/units'
import { DEFAULT_SETTINGS, updateSettings, useSettings } from '../lib/settings'
import { range } from '../ui/kit'
import { haptic } from '../lib/haptics'
import { biometricsAvailable, registerBiometric } from '../lib/auth'
import { PasscodeSetup } from './Lock'
import { RecognitionForm } from './Recognition'

type Step =
  | 'welcome' | 'name' | 'sex' | 'birthday' | 'height' | 'weight' | 'activity' | 'goal' | 'mode'
  | 'goalWeight' | 'targetDate' | 'calories' | 'weighIn' | 'security' | 'recognition' | 'building' | 'done'

interface Draft {
  name: string
  sex: Sex | null
  birthday: string
  units: Units
  heightCm: number
  weightKg: number
  activity: ActivityLevel | null
  goal: GoalType | null
  planMode: PlanMode
  goalWeightKg: number
  targetDate: string
  customCalories: number
  weighInDay: number
}

const today = iso()

export function Onboarding({ onFinish }: { onFinish: () => void }) {
  const ui = useUI()
  const s = useSettings()
  const [d, setD] = useState<Draft>({
    name: '',
    sex: null,
    birthday: `${new Date().getFullYear() - 25}-06-15`,
    units: navigator.language === 'en-US' || navigator.language === 'en' ? 'imperial' : 'metric',
    heightCm: 175,
    weightKg: 85,
    activity: null,
    goal: null,
    planMode: 'weight',
    goalWeightKg: 75,
    targetDate: addDays(today, 182),
    customCalories: 1800,
    weighInDay: new Date().getDay(),
  })
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const [stepIdx, setStepIdx] = useState(0)
  const [dir, setDir] = useState(1)
  const [plan, setPlan] = useState<Plan | null>(null)

  const steps: Step[] = useMemo(() => {
    const out: Step[] = ['welcome', 'name', 'sex', 'birthday', 'height', 'weight', 'activity', 'goal']
    if (d.goal && d.goal !== 'maintain') {
      out.push('mode')
      if (d.planMode === 'weight') out.push('goalWeight', 'targetDate')
      else out.push('calories')
    } else if (d.goal === 'maintain') out.push('mode')
    if (d.goal === 'maintain' && d.planMode === 'calories') out.push('calories')
    out.push('weighIn', 'security', 'recognition', 'building', 'done')
    return out
  }, [d.goal, d.planMode])

  const step = steps[stepIdx]
  const go = (n: number) => {
    haptic()
    setDir(n)
    setStepIdx((i) => Math.max(0, Math.min(steps.length - 1, i + n)))
  }

  // Sensible default goal weight when goal changes
  useEffect(() => {
    if (d.goal === 'lose' && d.goalWeightKg >= d.weightKg) set({ goalWeightKg: round(d.weightKg * 0.88, 1) })
    if (d.goal === 'gain' && d.goalWeightKg <= d.weightKg) set({ goalWeightKg: round(d.weightKg * 1.06, 1) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.goal])

  const profile = (): Profile => ({
    name: d.name.trim(),
    sex: d.sex || 'male',
    birthday: d.birthday,
    heightCm: d.heightCm,
    startWeightKg: d.weightKg,
    startDate: today,
    activity: d.activity || 'light',
    goal: d.goal || 'lose',
    planMode: d.goal === 'maintain' && d.planMode === 'weight' ? 'weight' : d.planMode,
    goalWeightKg: d.goal === 'maintain' ? d.weightKg : d.goalWeightKg,
    targetDate: d.targetDate,
    customCalories: d.customCalories,
  })

  const previewPlan = useMemo(() => computePlan(profile(), { ...DEFAULT_SETTINGS, ...s, units: d.units }, d.weightKg), [d, s])

  // "Building" step: persist everything, then reveal
  useEffect(() => {
    if (step !== 'building') return
    let cancelled = false
    ;(async () => {
      const p = profile()
      await updateSettings({ units: d.units, weighInDay: d.weighInDay })
      await kvSet('profile', p)
      await db.weights.clear()
      await db.weights.add({ id: uid(), date: today, time: Date.now(), kg: d.weightKg, source: 'onboarding' })
      const pl = computePlan(p, { ...s, units: d.units, weighInDay: d.weighInDay }, d.weightKg)
      await kvSet('plan', pl)
      setPlan(pl)
      setTimeout(() => !cancelled && go(1), 2200)
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  const canContinue = (() => {
    switch (step) {
      case 'name': return d.name.trim().length > 0
      case 'sex': return !!d.sex
      case 'birthday': return ageFrom(d.birthday) >= 13 && ageFrom(d.birthday) < 100
      case 'activity': return !!d.activity
      case 'goal': return !!d.goal
      case 'goalWeight': return d.goal === 'lose' ? d.goalWeightKg < d.weightKg : d.goalWeightKg > d.weightKg
      case 'targetDate': return diffDays(d.targetDate, today) >= 14
      default: return true
    }
  })()

  const units = d.units
  const unitSwitch = (
    <Segmented
      value={units}
      onChange={(u) => set({ units: u })}
      options={[{ value: 'imperial', label: 'Imperial' }, { value: 'metric', label: 'Metric' }]}
      style={{ width: 220, margin: '0 auto 8px' }}
    />
  )

  const pace = (() => {
    const days = Math.max(1, diffDays(d.targetDate, today))
    const kgPerWeek = (Math.abs(d.weightKg - d.goalWeightKg) / days) * 7
    const shown = units === 'imperial' ? kgToLb(kgPerWeek) : kgPerWeek
    const pct = kgPerWeek / d.weightKg
    const level = d.goal === 'gain'
      ? kgPerWeek > 0.5 ? 'fast' : 'good'
      : pct > 0.01 ? 'fast' : pct < 0.0025 ? 'slow' : 'good'
    return { shown: round(shown, 1), level }
  })()

  const body: Record<Step, () => ReactNode> = {
    welcome: () => (
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center', gap: 18, paddingTop: '18vh' }}>
        <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ ...spring, delay: 0.1 }}>
          <Logo size={84} />
        </motion.div>
        <div className="large-title" style={{ fontSize: 40, margin: 0 }}>Plate</div>
        <div className="title-3 secondary" style={{ fontWeight: 500, maxWidth: 300, lineHeight: 1.35 }}>
          Snap your food. Know your numbers. Reach your goal.
        </div>
        <div className="row gap-6 footnote secondary" style={{ marginTop: 18 }}>
          <Icon name="lock" size={15} />
          Everything stays on this iPhone
        </div>
      </div>
    ),
    name: () => (
      <Q title="What should we call you?" sub="Used to personalize the app. Stays on your device.">
        <input
          className="field"
          autoFocus
          placeholder="First name"
          value={d.name}
          onChange={(e) => set({ name: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && canContinue && go(1)}
          style={{ fontSize: 22, height: 62, fontWeight: 600 }}
          autoComplete="given-name"
        />
      </Q>
    ),
    sex: () => (
      <Q title="Choose your sex" sub="Used to calculate your metabolism accurately.">
        <Options value={d.sex} onChange={(v) => set({ sex: v })} options={[{ value: 'male', title: 'Male' }, { value: 'female', title: 'Female' }]} />
      </Q>
    ),
    birthday: () => (
      <Q title="When were you born?" sub={`You're ${ageFrom(d.birthday)} years old.`}>
        <DateWheels value={d.birthday} onChange={(v) => set({ birthday: v })} minYear={1930} maxYear={new Date().getFullYear() - 13} />
      </Q>
    ),
    height: () => (
      <Q title="How tall are you?">
        {unitSwitch}
        <HeightPicker cm={d.heightCm} units={units} onChange={(cm) => set({ heightCm: cm })} />
      </Q>
    ),
    weight: () => (
      <Q title="What do you weigh now?" sub="You'll update this once a week to keep your plan accurate.">
        {unitSwitch}
        <WeightPicker kg={d.weightKg} units={units} onChange={(kg) => set({ weightKg: kg })} />
      </Q>
    ),
    activity: () => (
      <Q title="How active are you?" sub="Think about a typical week.">
        <Options
          value={d.activity}
          onChange={(v) => set({ activity: v })}
          options={(Object.keys(ACTIVITY) as ActivityLevel[]).map((k) => ({ value: k, title: ACTIVITY[k].label, sub: ACTIVITY[k].detail }))}
        />
      </Q>
    ),
    goal: () => (
      <Q title="What's your goal?">
        <Options
          value={d.goal}
          onChange={(v) => set({ goal: v })}
          options={[
            { value: 'lose', title: 'Lose weight', icon: 'chart' },
            { value: 'maintain', title: 'Maintain weight', icon: 'target' },
            { value: 'gain', title: 'Gain weight', icon: 'dumbbell' },
          ]}
        />
      </Q>
    ),
    mode: () => (
      <Q title="How do you want to set your target?" sub="You can change this any time in Settings.">
        <Options
          value={d.planMode}
          onChange={(v) => set({ planMode: v })}
          options={
            d.goal === 'maintain'
              ? [
                  { value: 'weight', title: 'Calculate it for me', sub: 'Based on your body and activity', icon: 'target' },
                  { value: 'calories', title: 'I have a calorie number', sub: 'Set your own daily target', icon: 'flame' },
                ]
              : [
                  { value: 'weight', title: 'Goal weight by a date', sub: 'We work out your daily calories', icon: 'calendar' },
                  { value: 'calories', title: 'Daily calorie target', sub: 'You already know your number', icon: 'flame' },
                ]
          }
        />
      </Q>
    ),
    goalWeight: () => (
      <Q title="What's your goal weight?" sub={`That's ${fmtWeight(Math.abs(d.weightKg - d.goalWeightKg), units)} ${d.goal === 'lose' ? 'to lose' : 'to gain'}.`}>
        <WeightPicker kg={d.goalWeightKg} units={units} onChange={(kg) => set({ goalWeightKg: kg })} />
      </Q>
    ),
    targetDate: () => (
      <Q title="When do you want to get there?">
        <div className="row gap-8" style={{ justifyContent: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
          {[
            ['3 mo', 91],
            ['6 mo', 182],
            ['9 mo', 273],
            ['1 yr', 365],
          ].map(([l, n]) => (
            <button
              key={l}
              className={`btn small ${diffDays(d.targetDate, today) === n ? 'primary' : 'secondary'}`}
              onClick={() => {
                haptic()
                set({ targetDate: addDays(today, n as number) })
              }}
            >
              {l}
            </button>
          ))}
        </div>
        <DateWheels value={d.targetDate} onChange={(v) => set({ targetDate: v })} minYear={new Date().getFullYear()} maxYear={new Date().getFullYear() + 4} />
        <div className="card tight center" style={{ marginTop: 6 }}>
          <div className="title-2 num">
            {pace.shown} {weightUnit(units)}
            <span className="subhead secondary" style={{ fontWeight: 400 }}> per week</span>
          </div>
          <div
            className="footnote"
            style={{ marginTop: 4, fontWeight: 600, color: pace.level === 'good' ? 'var(--good)' : pace.level === 'fast' ? 'var(--warn)' : 'var(--label-2)' }}
          >
            {pace.level === 'good' ? 'A realistic, sustainable pace' : pace.level === 'fast' ? 'Aggressive. Your plan will cap it at a safer pace' : 'Slow and steady'}
          </div>
        </div>
      </Q>
    ),
    calories: () => (
      <Q title="Your daily calorie target" sub={`Your estimated maintenance is about ${previewPlan.tdee.toLocaleString()} kcal.`}>
        <NumberWheel value={d.customCalories} onChange={(v) => set({ customCalories: v })} values={range(1000, 4500, 10)} unit="kcal" format={(v) => v.toLocaleString()} />
      </Q>
    ),
    weighIn: () => (
      <Q title="Pick a weekly weigh-in day" sub="Weigh yourself first thing in the morning. Your plan updates each time.">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
          {WEEKDAYS.map((w, i) => (
            <button key={w} className={`option ${d.weighInDay === i ? 'on' : ''}`} style={{ minHeight: 54, justifyContent: 'center' }} onClick={() => { haptic(); set({ weighInDay: i }) }}>
              <span className="o-title">{w}</span>
            </button>
          ))}
        </div>
      </Q>
    ),
    security: () => <SecurityStep />,
    recognition: () => (
      <Q title="Turn on food scanning" sub="Photo scanning runs on a free service with your own key. Google Gemini takes about a minute to set up and needs no card. You can do this later.">
        <RecognitionForm s={s} />
      </Q>
    ),
    building: () => (
      <div className="stack" style={{ alignItems: 'center', paddingTop: '22vh', gap: 24, textAlign: 'center' }}>
        <Building />
        <div className="title-2">Building your plan</div>
        <div className="subhead secondary">Calculating metabolism, targets and macros…</div>
      </div>
    ),
    done: () => (plan ? <PlanReveal plan={plan} d={d} /> : null),
  }

  const isIntro = step === 'welcome'
  const hideNav = step === 'building'
  const ctaLabel = step === 'welcome' ? 'Get started' : step === 'done' ? 'Start tracking' : step === 'security' || step === 'recognition' ? 'Continue' : 'Continue'
  const progress = stepIdx / (steps.length - 2)

  return (
    <div className="app">
      {!isIntro && !hideNav && step !== 'done' && (
        <div className="row gap-12" style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 3, padding: 'calc(var(--safe-top) + 8px) 18px 8px' }}>
          <button className="icon-btn" onClick={() => go(-1)} aria-label="Back">
            <Icon name="chev-l" size={20} stroke={2.6} />
          </button>
          <div className="progress-track grow" style={{ height: 5 }}>
            <div className="progress-fill" style={{ width: `${Math.max(4, progress * 100)}%`, background: 'var(--label)' }} />
          </div>
          {(step === 'security' || step === 'recognition') && (
            <button className="link-btn" style={{ color: 'var(--label-2)' }} onClick={() => go(1)}>
              Skip
            </button>
          )}
        </div>
      )}
      <AnimatePresence initial={false} custom={dir} mode="popLayout">
        <motion.div
          key={step}
          custom={dir}
          initial={{ x: dir > 0 ? 60 : -60, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: dir > 0 ? -60 : 60, opacity: 0 }}
          transition={{ ...spring, opacity: { duration: 0.2 } }}
          className="screen"
          style={{ paddingTop: 'calc(var(--safe-top) + 64px)', paddingBottom: 'calc(var(--safe-bottom) + 110px)' }}
        >
          {body[step]()}
        </motion.div>
      </AnimatePresence>
      {!hideNav && (
        <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '16px 18px calc(var(--safe-bottom) + 14px)', background: 'linear-gradient(transparent, var(--bg) 30%)', zIndex: 3 }}>
          <button
            className="btn primary block"
            style={{ height: 58 }}
            disabled={!canContinue}
            onClick={() => {
              if (step === 'done') {
                haptic()
                onFinish()
                ui.toast(`Welcome, ${d.name.trim()}`, 'check')
              } else go(1)
            }}
          >
            {ctaLabel}
          </button>
        </div>
      )}
    </div>
  )
}

function Q({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="stack" style={{ gap: 0 }}>
      <div className="title-1" style={{ marginTop: 10 }}>{title}</div>
      {sub && <div className="subhead secondary" style={{ marginTop: 8, lineHeight: 1.4 }}>{sub}</div>}
      <div style={{ marginTop: 30 }} className="stack">
        {children}
      </div>
    </div>
  )
}

function Options<T extends string>({ value, onChange, options }: { value: T | null; onChange: (v: T) => void; options: { value: T; title: string; sub?: string; icon?: string }[] }) {
  return (
    <div className="stack" style={{ gap: 10 }}>
      {options.map((o) => (
        <button
          key={o.value}
          className={`option ${value === o.value ? 'on' : ''}`}
          onClick={() => {
            haptic()
            onChange(o.value)
          }}
        >
          {o.icon && (
            <span className="o-icon">
              <Icon name={o.icon} size={20} />
            </span>
          )}
          <span className="grow">
            <div className="o-title">{o.title}</div>
            {o.sub && <div className="o-sub">{o.sub}</div>}
          </span>
        </button>
      ))}
    </div>
  )
}

function SecurityStep() {
  const ui = useUI()
  const s = useSettings()
  const [bio, setBio] = useState(false)
  useEffect(() => {
    biometricsAvailable().then(setBio)
  }, [])
  const setPass = () =>
    ui.openSheet(
      (close) => (
        <PasscodeSetup
          close={close}
          onDone={async (pinHash, salt) => {
            await updateSettings({ lock: { enabled: true, pinHash, salt } as any })
            ui.toast('Passcode set', 'lock')
          }}
        />
      ),
      { full: true },
    )
  const faceId = async () => {
    try {
      const credId = await registerBiometric(s.lock.pinHash ? 'Plate' : 'Plate')
      await updateSettings({ lock: { faceId: true, credId } as any })
      ui.toast('Face ID is on', 'faceid')
    } catch {
      ui.toast('Face ID wasn’t set up')
    }
  }
  return (
    <Q title="Lock your data" sub="Plate keeps your account on this device only. Add a passcode so nobody else can open it.">
      <div className="stack" style={{ gap: 10 }}>
        <button className={`option ${s.lock.enabled ? 'on' : ''}`} onClick={setPass}>
          <span className="o-icon"><Icon name="lock" size={20} /></span>
          <span className="grow">
            <div className="o-title">{s.lock.enabled ? 'Passcode set' : 'Set a passcode'}</div>
            <div className="o-sub">4 digits, asked when you open the app</div>
          </span>
          {s.lock.enabled && <Icon name="check" size={20} stroke={2.8} />}
        </button>
        {bio && (
          <button className={`option ${s.lock.faceId ? 'on' : ''}`} disabled={!s.lock.enabled} style={{ opacity: s.lock.enabled ? 1 : 0.45 }} onClick={faceId}>
            <span className="o-icon"><Icon name="faceid" size={20} /></span>
            <span className="grow">
              <div className="o-title">{s.lock.faceId ? 'Face ID on' : 'Use Face ID'}</div>
              <div className="o-sub">Unlock with a glance</div>
            </span>
            {s.lock.faceId && <Icon name="check" size={20} stroke={2.8} />}
          </button>
        )}
      </div>
    </Q>
  )
}

function Building() {
  const [p, setP] = useState(0)
  useEffect(() => {
    const t = setTimeout(() => setP(1), 80)
    return () => clearTimeout(t)
  }, [])
  return (
    <div style={{ position: 'relative' }}>
      <Ring value={p} size={132} stroke={11} duration={2}>
        <Icon name="flame" size={36} fill />
      </Ring>
    </div>
  )
}

function PlanReveal({ plan, d }: { plan: Plan; d: Draft }) {
  const m = [
    { label: 'Protein', v: plan.protein, c: 'var(--protein)', icon: 'bolt' },
    { label: 'Carbs', v: plan.carbs, c: 'var(--carbs)', icon: 'wheat' },
    { label: 'Fat', v: plan.fat, c: 'var(--fat)', icon: 'drop' },
  ]
  const lb = d.units === 'imperial'
  const weekly = Math.abs(lb ? kgToLb(plan.weeklyChangeKg) : plan.weeklyChangeKg)
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="center" style={{ marginTop: 6 }}>
        <div className="row gap-6" style={{ justifyContent: 'center', color: 'var(--good)' }}>
          <Icon name="check" size={18} stroke={3} />
          <span className="headline">Your plan is ready</span>
        </div>
        {plan.projectedDate && d.goal !== 'maintain' && (
          <div className="title-1" style={{ marginTop: 10 }}>
            Reach {fmtWeight(d.goalWeightKg, d.units, 0)}
            <br />
            by {fmtLong(plan.projectedDate)}
          </div>
        )}
        {d.goal === 'maintain' && <div className="title-1" style={{ marginTop: 10 }}>Hold steady at {fmtWeight(d.weightKg, d.units, 0)}</div>}
      </div>
      <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
        <Ring value={1} size={110} stroke={10}>
          <div className="center">
            <div className="title-2 round num">{plan.calories.toLocaleString()}</div>
            <div className="caption secondary">kcal / day</div>
          </div>
        </Ring>
        <div className="stack grow" style={{ gap: 10 }}>
          {m.map((x) => (
            <div key={x.label} className="row between">
              <span className="row gap-8 subhead">
                <span className="dot" style={{ background: x.c }} />
                {x.label}
              </span>
              <span className="headline num">{x.v}g</span>
            </div>
          ))}
        </div>
      </div>
      <div className="card tight stack" style={{ gap: 10 }}>
        <Line k="Metabolism (BMR)" v={`${plan.bmr.toLocaleString()} kcal`} />
        <Line k="Maintenance" v={`${plan.tdee.toLocaleString()} kcal`} />
        {d.goal !== 'maintain' && <Line k={plan.dailyDelta < 0 ? 'Daily deficit' : 'Daily surplus'} v={`${Math.abs(plan.dailyDelta).toLocaleString()} kcal`} />}
        {d.goal !== 'maintain' && <Line k="Expected pace" v={`${round(weekly, 1)} ${lb ? 'lb' : 'kg'} / week`} />}
      </div>
      {plan.warnings.map((w) => (
        <div key={w} className="notice">
          <Icon name="info" size={18} />
          <span>{w}</span>
        </div>
      ))}
      <div className="footnote tertiary center" style={{ padding: '0 10px' }}>
        Estimates use the Mifflin–St Jeor equation. Plate isn't medical advice.
      </div>
    </div>
  )
}

function Line({ k, v }: { k: string; v: string }) {
  return (
    <div className="row between subhead">
      <span className="secondary">{k}</span>
      <span className="num" style={{ fontWeight: 600 }}>{v}</span>
    </div>
  )
}
