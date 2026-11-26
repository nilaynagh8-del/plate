import { useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { kvGet, type Profile } from '../db'
import { Icon } from '../ui/Icon'
import { Segmented, spring, useUI } from '../ui/kit'
import { addDays, diffDays, fmtDay, fmtLong, fmtShort, iso, parseISO, WEEKDAY_LETTERS } from '../lib/date'
import { fmtNum, fmtWeight, round, weightIn, weightUnit } from '../lib/units'
import { useSettings } from '../lib/settings'
import { nextWeighIn, usePlan, useRange, useWeights } from '../lib/data'
import { bmi, bmiLabel, KCAL_PER_KG, weightTrend } from '../lib/calc'
import { WeighInSheet } from './Activity'

type RangeKey = '1M' | '3M' | '6M' | '1Y' | 'All'
const RANGE_DAYS: Record<RangeKey, number> = { '1M': 30, '3M': 91, '6M': 182, '1Y': 365, All: 100000 }

export function Progress() {
  const ui = useUI()
  const s = useSettings()
  const plan = usePlan()
  const weights = useWeights()
  const profile = useLiveQuery(() => kvGet<Profile>('profile'), [])
  const [rk, setRk] = useState<RangeKey>('3M')
  const today = iso()
  const last7 = useRange(addDays(today, -6), today) || {}
  const last28 = useRange(addDays(today, -27), today) || {}

  // daily latest weight
  const daily = useMemo(() => {
    const m = new Map<string, number>()
    for (const w of weights) m.set(w.date, w.kg)
    return [...m.entries()].map(([date, kg]) => ({ date, kg })).sort((a, b) => (a.date < b.date ? -1 : 1))
  }, [weights])

  if (!profile) return <div className="screen" />
  const current = daily.length ? daily[daily.length - 1].kg : profile.startWeightKg
  const start = profile.startWeightKg
  const goal = profile.goalWeightKg
  const totalChange = start - goal
  const done = start - current
  const pct = profile.goal === 'maintain' || Math.abs(totalChange) < 0.1 ? 1 : Math.max(0, Math.min(1, done / totalChange))
  const lastW = weights[weights.length - 1]
  const next = nextWeighIn(lastW, s)
  const nextIn = diffDays(next, today)

  const b = bmi(current, profile.heightCm)

  // Adaptive maintenance estimate from the last 28 days
  const adaptive = (() => {
    const from = addDays(today, -27)
    const pts = daily.filter((p) => p.date >= from)
    const loggedDays = Object.values(last28).filter((d) => d.count > 0)
    if (pts.length < 3 || loggedDays.length < 10 || diffDays(pts[pts.length - 1].date, pts[0].date) < 13) return null
    const tr = weightTrend(pts)
    if (!tr) return null
    const avgIn = loggedDays.reduce((a, d) => a + d.calories, 0) / loggedDays.length
    return Math.round(avgIn - tr.slope * KCAL_PER_KG)
  })()

  // Trend projection
  const trend = (() => {
    const pts = daily.filter((p) => p.date >= addDays(today, -42))
    if (pts.length < 2 || diffDays(pts[pts.length - 1].date, pts[0].date) < 7) return null
    const tr = weightTrend(pts)
    if (!tr) return null
    const weekly = tr.slope * 7
    let eta: string | null = null
    if (profile.goal !== 'maintain' && Math.abs(tr.slope) > 0.001 && Math.sign(goal - current) === Math.sign(tr.slope)) {
      const days = Math.round((goal - current) / tr.slope)
      if (days > 0 && days < 3000) eta = addDays(today, days)
    }
    return { weekly, eta }
  })()

  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
  const weekVals = week.map((d) => last7[d]?.calories || 0)
  const logged = weekVals.filter((v) => v > 0)
  const avg = logged.length ? logged.reduce((a, b) => a + b, 0) / logged.length : 0
  const target = plan?.calories || 0
  const maxBar = Math.max(target * 1.25, ...weekVals, 1)

  return (
    <div className="screen">
      <div className="large-title" style={{ marginTop: 10 }}>Progress</div>

      {/* Weight */}
      <div className="card">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="subhead secondary">Current weight</div>
            <div className="round num" style={{ fontSize: 40, fontWeight: 700, letterSpacing: '-0.03em', marginTop: 4 }}>
              {round(weightIn(current, s.units), 1)}
              <span style={{ fontSize: 20, fontWeight: 600, marginLeft: 4 }}>{weightUnit(s.units)}</span>
            </div>
          </div>
          <button className="btn primary small" onClick={() => ui.openSheet((c) => <WeighInSheet close={c} />)}>
            <Icon name="plus" size={16} stroke={2.8} />
            Log
          </button>
        </div>
        {profile.goal !== 'maintain' && (
          <>
            <div className="progress-track" style={{ marginTop: 16 }}>
              <div className="progress-fill" style={{ width: `${Math.max(2, pct * 100)}%`, background: 'var(--label)' }} />
            </div>
            <div className="row between footnote secondary" style={{ marginTop: 8 }}>
              <span>Start {fmtWeight(start, s.units, 1)}</span>
              <span>{Math.round(pct * 100)}%</span>
              <span>Goal {fmtWeight(goal, s.units, 1)}</span>
            </div>
          </>
        )}
        <div className="divider" />
        <div className="row gap-8 subhead">
          <Icon name="calendar" size={18} style={{ color: 'var(--label-2)' }} />
          <span className="grow secondary">Next weigh-in</span>
          <span style={{ fontWeight: 600 }}>{nextIn <= 0 ? 'Today' : nextIn === 1 ? 'Tomorrow' : fmtDay(next)}</span>
        </div>
      </div>

      {/* Chart */}
      <div className="section-title">Weight trend</div>
      <div className="card" style={{ paddingBottom: 14 }}>
        <Segmented value={rk} onChange={setRk} options={(Object.keys(RANGE_DAYS) as RangeKey[]).map((k) => ({ value: k, label: k }))} />
        <WeightChart points={daily.filter((p) => p.date >= addDays(today, -RANGE_DAYS[rk]))} goal={profile.goal !== 'maintain' ? goal : undefined} units={s.units} />
        {trend && (
          <div className="row between subhead" style={{ marginTop: 6 }}>
            <span className="secondary">Average change</span>
            <span style={{ fontWeight: 600 }} className="num">
              {trend.weekly > 0 ? '+' : trend.weekly < 0 ? '−' : ''}
              {fmtWeight(Math.abs(trend.weekly), s.units, 1)} / week
            </span>
          </div>
        )}
      </div>

      {/* Calories */}
      <div className="section-title">
        <span>Calories</span>
        <small>Last 7 days</small>
      </div>
      <div className="card">
        <div className="row between" style={{ alignItems: 'flex-end' }}>
          <div>
            <div className="subhead secondary">Daily average</div>
            <div className="title-1 round num" style={{ marginTop: 2 }}>
              {fmtNum(avg)} <span className="subhead secondary" style={{ fontWeight: 500 }}>kcal</span>
            </div>
          </div>
          {target > 0 && avg > 0 && (
            <div className={`chip`} style={{ color: avg <= target * 1.03 ? 'var(--good)' : 'var(--warn)', background: avg <= target * 1.03 ? 'rgba(52,199,89,0.12)' : 'rgba(255,159,10,0.12)', fontSize: 13 }}>
              {avg <= target ? `${fmtNum(target - avg)} under target` : `${fmtNum(avg - target)} over target`}
            </div>
          )}
        </div>
        <div style={{ position: 'relative', height: 150, marginTop: 18, display: 'flex', alignItems: 'flex-end', gap: 10 }}>
          {target > 0 && (
            <div style={{ position: 'absolute', left: 0, right: 0, bottom: `${(target / maxBar) * 100}%`, borderTop: '1.5px dashed var(--label-3)', zIndex: 1 }}>
              <span className="caption secondary" style={{ position: 'absolute', right: 0, top: -18 }}>{fmtNum(target)}</span>
            </div>
          )}
          {week.map((d, i) => {
            const v = weekVals[i]
            const overT = target && v > target * 1.05
            return (
              <div key={d} className="grow" style={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center' }}>
                <motion.div
                  initial={{ height: 0 }}
                  animate={{ height: `${(v / maxBar) * 100}%` }}
                  transition={{ ...spring, delay: i * 0.04 }}
                  style={{ width: '100%', maxWidth: 30, borderRadius: 8, background: v ? (overT ? 'var(--warn)' : 'var(--label)') : 'var(--fill-2)', minHeight: 6 }}
                />
              </div>
            )
          })}
        </div>
        <div className="row" style={{ gap: 10, marginTop: 8 }}>
          {week.map((d) => (
            <span key={d} className="grow center caption secondary" style={{ fontWeight: d === today ? 700 : 500, color: d === today ? 'var(--label)' : undefined }}>
              {WEEKDAY_LETTERS[parseISO(d).getDay()]}
            </span>
          ))}
        </div>
      </div>

      {/* Insights */}
      <div className="section-title">Insights</div>
      <div className="stack" style={{ gap: 10 }}>
        <div className="card">
          <div className="row between">
            <span className="headline">BMI</span>
            <span className="chip" style={{ fontSize: 13 }}>{bmiLabel(b)}</span>
          </div>
          <div className="title-1 round num" style={{ marginTop: 6 }}>{round(b, 1)}</div>
          <BmiScale value={b} />
        </div>

        <div className="card stack" style={{ gap: 12 }}>
          <InsightRow icon="flame" label="Plan target" value={plan ? `${fmtNum(plan.calories)} kcal` : '—'} />
          <InsightRow icon="target" label="Estimated maintenance" value={plan ? `${fmtNum(plan.tdee)} kcal` : '—'} sub="From your body stats and activity" />
          <InsightRow
            icon="chart"
            label="Measured maintenance"
            value={adaptive ? `${fmtNum(adaptive)} kcal` : 'Learning'}
            sub={adaptive ? 'From your intake and weight change, last 4 weeks' : 'Needs 2 weeks of logging and 3 weigh-ins'}
          />
          {plan?.projectedDate && <InsightRow icon="calendar" label="Plan goal date" value={fmtLong(plan.projectedDate)} />}
          {trend?.eta && <InsightRow icon="pulse" label="At your current pace" value={fmtLong(trend.eta)} />}
        </div>
        {adaptive && plan && Math.abs(adaptive - plan.tdee) > 200 && (
          <div className="notice">
            <Icon name="info" size={18} />
            <span>
              Your real maintenance looks {adaptive > plan.tdee ? 'higher' : 'lower'} than estimated by about {fmtNum(Math.abs(adaptive - plan.tdee))} kcal. Consider setting a custom calorie target in Settings.
            </span>
          </div>
        )}
      </div>
    </div>
  )
}

function InsightRow({ icon, label, value, sub }: { icon: string; label: string; value: string; sub?: string }) {
  return (
    <div className="row gap-12">
      <span className="row-icon" style={{ background: 'var(--fill-2)', color: 'var(--label)', width: 34, height: 34, borderRadius: 10 }}>
        <Icon name={icon} size={18} fill={icon === 'flame'} />
      </span>
      <div className="grow">
        <div className="subhead">{label}</div>
        {sub && <div className="caption secondary" style={{ marginTop: 1 }}>{sub}</div>}
      </div>
      <span className="subhead num" style={{ fontWeight: 600 }}>{value}</span>
    </div>
  )
}

function BmiScale({ value }: { value: number }) {
  const min = 15,
    max = 40
  const pos = Math.max(0, Math.min(1, (value - min) / (max - min)))
  const stops = [
    { to: 18.5, c: '#4d8ef0' },
    { to: 25, c: '#34c759' },
    { to: 30, c: '#ff9f0a' },
    { to: 40, c: '#ff3b30' },
  ]
  let prev = min
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ position: 'relative', height: 8, borderRadius: 4, display: 'flex', overflow: 'visible' }}>
        {stops.map((s, i) => {
          const w = ((s.to - prev) / (max - min)) * 100
          prev = s.to
          return <div key={i} style={{ width: `${w}%`, background: s.c, height: 8, borderRadius: i === 0 ? '4px 0 0 4px' : i === stops.length - 1 ? '0 4px 4px 0' : 0, marginRight: i < stops.length - 1 ? 2 : 0 }} />
        })}
        <div style={{ position: 'absolute', left: `${pos * 100}%`, top: -5, width: 4, height: 18, borderRadius: 2, background: 'var(--label)', transform: 'translateX(-50%)', boxShadow: '0 0 0 2px var(--card)' }} />
      </div>
      <div className="row between caption secondary" style={{ marginTop: 8 }}>
        <span>Under</span>
        <span>Healthy</span>
        <span>Over</span>
        <span>Obese</span>
      </div>
    </div>
  )
}

function WeightChart({ points, goal, units }: { points: { date: string; kg: number }[]; goal?: number; units: 'imperial' | 'metric' }) {
  const ref = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const W = 340,
    H = 180,
    padT = 16,
    padB = 22,
    padL = 4,
    padR = 36
  if (points.length < 2) {
    return (
      <div className="empty" style={{ height: H, justifyContent: 'center' }}>
        <Icon name="chart" size={28} style={{ color: 'var(--label-3)' }} />
        <div className="subhead secondary">Log a few weigh-ins to see your trend.</div>
      </div>
    )
  }
  const vals = points.map((p) => weightIn(p.kg, units))
  const dMin = Math.min(...vals)
  const dMax = Math.max(...vals)
  const gRaw = goal != null ? weightIn(goal, units) : undefined
  // Only draw the goal line when it's close enough not to flatten the trend
  const g = gRaw != null && Math.min(Math.abs(gRaw - dMin), Math.abs(gRaw - dMax)) <= Math.max(4, (dMax - dMin) * 1.5) ? gRaw : undefined
  let lo = Math.min(...vals, ...(g != null ? [g] : []))
  let hi = Math.max(...vals, ...(g != null ? [g] : []))
  const padV = Math.max(1, (hi - lo) * 0.12)
  lo -= padV
  hi += padV
  const t0 = parseISO(points[0].date).getTime()
  const t1 = parseISO(points[points.length - 1].date).getTime()
  const x = (d: string) => padL + ((parseISO(d).getTime() - t0) / Math.max(1, t1 - t0)) * (W - padL - padR)
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB)
  const pts = points.map((p, i) => [x(p.date), y(vals[i])] as const)
  // smooth path (Catmull–Rom to Bezier)
  let d = `M${pts[0][0]},${pts[0][1]}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i],
      p1 = pts[i],
      p2 = pts[i + 1],
      p3 = pts[i + 2] || p2
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`
  }
  const area = `${d} L${pts[pts.length - 1][0]},${H - padB} L${pts[0][0]},${H - padB} Z`
  const ticks = [lo + (hi - lo) * 0.15, (lo + hi) / 2, hi - (hi - lo) * 0.15]

  const onMove = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect()
    const px = ((clientX - r.left) / r.width) * W
    let best = 0
    for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i][0] - px) < Math.abs(pts[best][0] - px)) best = i
    setHover(best)
  }

  return (
    <div
      ref={ref}
      style={{ position: 'relative', marginTop: 14, touchAction: 'pan-y' }}
      onPointerDown={(e) => onMove(e.clientX)}
      onPointerMove={(e) => (e.buttons || e.pointerType === 'touch') && onMove(e.clientX)}
      onPointerLeave={() => setHover(null)}
      onPointerUp={() => setTimeout(() => setHover(null), 1400)}
    >
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', overflow: 'visible' }}>
        <defs>
          <linearGradient id="wfill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--label)" stopOpacity="0.14" />
            <stop offset="1" stopColor="var(--label)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--sep)" strokeWidth="1" />
            <text x={W - padR + 6} y={y(t) + 4} fontSize="11" fill="var(--label-2)">{Math.round(t)}</text>
          </g>
        ))}
        {g != null && (
          <g>
            <line x1={padL} x2={W - padR} y1={y(g)} y2={y(g)} stroke="var(--good)" strokeWidth="1.5" strokeDasharray="4 4" />
            <text x={W - padR + 6} y={y(g) + 4} fontSize="11" fontWeight="600" fill="var(--good)">Goal</text>
          </g>
        )}
        <path d={area} fill="url(#wfill)" />
        <motion.path d={d} fill="none" stroke="var(--label)" strokeWidth="2.6" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.32, 0.72, 0, 1] }} />
        {pts.map((p, i) => (
          <circle key={i} cx={p[0]} cy={p[1]} r={hover === i ? 5.5 : pts.length > 40 ? 0 : 3} fill="var(--card)" stroke="var(--label)" strokeWidth="2" />
        ))}
        <text x={padL} y={H - 4} fontSize="11" fill="var(--label-2)">{fmtShort(points[0].date)}</text>
        <text x={W - padR} y={H - 4} fontSize="11" fill="var(--label-2)" textAnchor="end">{fmtShort(points[points.length - 1].date)}</text>
        {hover != null && <line x1={pts[hover][0]} x2={pts[hover][0]} y1={padT - 6} y2={H - padB} stroke="var(--label-3)" strokeWidth="1" />}
      </svg>
      {hover != null && (
        <div className="chart-tip num" style={{ left: `${(pts[hover][0] / W) * 100}%`, top: -8 }}>
          {round(vals[hover], 1)} {weightUnit(units)} · {fmtShort(points[hover].date)}
        </div>
      )}
    </div>
  )
}

