import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, kvGet, kvSet, totals, type Entry, type Workout } from '../db'
import { Icon, Logo } from '../ui/Icon'
import { AnimatedNumber, Photo, Ring, spring, useUI } from '../ui/kit'
import { addDays, fmtDay, fmtTime, iso, parseISO, startOfWeek, WEEKDAY_LETTERS } from '../lib/date'
import { fmtG, fmtNum } from '../lib/units'
import { useSettings } from '../lib/settings'
import { useDay, useLatestWeight, useRange, useStreak, weighInDue } from '../lib/data'
import { hasRecognition, runAnalysis } from '../lib/ai'
import { haptic } from '../lib/haptics'
import { WORKOUTS } from '../lib/calc'
import { DescribeSheet, FoodSheet, MACROS, SearchSheet } from './Food'
import { ScanScreen } from './Scan'
import { syncHealthFromClipboard, WeighInSheet, WorkoutSheet } from './Activity'
import { InstallBanner } from './Install'
import { shouldOfferInstall } from '../lib/platform'

export function useAddActions(date: string, goToRecognition: () => void) {
  const ui = useUI()
  const s = useSettings()
  const scan = () => {
    if (!hasRecognition(s)) {
      goToRecognition()
      ui.toast('Connect food recognition to scan meals', 'camera')
      return
    }
    ui.openSheet((c) => <ScanScreen date={date} close={c} onNeedSetup={goToRecognition} />, { bare: true })
  }
  return {
    scan,
    search: () => ui.openSheet((c) => <SearchSheet date={date} close={c} />, { full: true }),
    describe: () => ui.openSheet((c) => <DescribeSheet date={date} close={c} />),
    exercise: () => ui.openSheet((c) => <WorkoutSheet date={date} close={c} />, { full: true }),
    weight: () => ui.openSheet((c) => <WeighInSheet close={c} />),
  }
}

export function AddMenu({ close, actions }: { close: () => void; actions: ReturnType<typeof useAddActions> }) {
  const tiles = [
    { icon: 'camera', label: 'Scan food', sub: 'Photo or nutrition label', run: actions.scan },
    { icon: 'search', label: 'Food database', sub: 'Search or saved foods', run: actions.search },
    { icon: 'text', label: 'Describe meal', sub: 'Type what you ate', run: actions.describe },
    { icon: 'flame', label: 'Exercise', sub: 'Log a workout', run: actions.exercise },
  ]
  return (
    <div className="sheet-body" style={{ paddingTop: 10 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {tiles.map((t, i) => (
          <motion.button
            key={t.label}
            className="card pressable"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...spring, delay: i * 0.035 }}
            style={{ textAlign: 'left', padding: 16, display: 'flex', flexDirection: 'column', gap: 18, minHeight: 128 }}
            onClick={() => {
              haptic()
              close()
              setTimeout(t.run, 120)
            }}
          >
            <span className="row-icon" style={{ width: 42, height: 42, borderRadius: 13, background: 'var(--fill-2)', color: 'var(--label)' }}>
              <Icon name={t.icon} size={22} fill={t.icon === 'flame'} />
            </span>
            <span>
              <div className="headline">{t.label}</div>
              <div className="footnote secondary" style={{ marginTop: 2 }}>{t.sub}</div>
            </span>
          </motion.button>
        ))}
      </div>
      <button
        className="card pressable row gap-12"
        style={{ width: '100%', marginTop: 10, padding: 14 }}
        onClick={() => {
          haptic()
          close()
          setTimeout(actions.weight, 120)
        }}
      >
        <span className="row-icon" style={{ width: 42, height: 42, borderRadius: 13, background: 'var(--fill-2)', color: 'var(--label)' }}>
          <Icon name="scale" size={22} />
        </span>
        <span className="grow" style={{ textAlign: 'left' }}>
          <div className="headline">Log weight</div>
          <div className="footnote secondary">Updates your plan</div>
        </span>
        <Icon name="chev-r" size={16} stroke={2.4} style={{ color: 'var(--label-3)' }} />
      </button>
    </div>
  )
}

export function Home({ date, setDate, goToRecognition }: { date: string; setDate: (d: string) => void; goToRecognition: () => void }) {
  const ui = useUI()
  const s = useSettings()
  const day = useDay(date)
  const streak = useStreak()
  const latest = useLatestWeight()
  const today = iso()
  const [showEaten, setShowEaten] = useState(false)
  const weekStart = startOfWeek(date, s.weekStart)
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart])
  const range = useRange(week[0], week[6]) || {}
  const due = latest !== undefined && weighInDue(latest, s)
  const profileName = useLiveQuery(async () => (await kvGet('profile'))?.name as string | undefined, [])

  // Auto-prompt weigh-in once per day when due
  useEffect(() => {
    if (!due || !s.weighInPrompt || date !== today) return
    ;(async () => {
      const prompted = await kvGet('weighInPromptedOn')
      if (prompted === today) return
      await kvSet('weighInPromptedOn', today)
      setTimeout(() => ui.openSheet((c) => <WeighInSheet close={c} weekly />), 700)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due])

  const items = useMemo(() => {
    if (!day) return []
    const list: ({ kind: 'food'; e: Entry } | { kind: 'workout'; w: Workout })[] = [
      ...day.entries.map((e) => ({ kind: 'food' as const, e })),
      ...day.workouts.map((w) => ({ kind: 'workout' as const, w })),
    ]
    return list.sort((a, b) => (b.kind === 'food' ? b.e.time : b.w.time) - (a.kind === 'food' ? a.e.time : a.w.time))
  }, [day])

  if (!day) return <div className="screen" />

  const calLeft = day.left.calories
  const over = calLeft < 0
  const progress = day.goal.calories > 0 ? day.eaten.calories / day.goal.calories : 0
  const hour = new Date().getHours()
  const greeting = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="screen">
      {/* Header */}
      <div className="row between" style={{ margin: '6px 0 10px' }}>
        <div className="row gap-8">
          <Logo size={30} />
          <div>
            <div className="title-2" style={{ lineHeight: 1 }}>Plate</div>
          </div>
        </div>
        <div className="row gap-8">
          {s.home.streak && (
            <div className="pill num" aria-label={`${streak} day streak`}>
              <Icon name="flame" size={16} fill style={{ color: streak ? 'var(--warn)' : 'var(--label-3)' }} />
              {streak}
            </div>
          )}
        </div>
      </div>

      {shouldOfferInstall() && <InstallBanner />}

      {/* Week strip */}
      <div className="week">
        {week.map((d) => {
          const r = range[d]
          const future = d > today
          const pct = r && day.goal.calories ? Math.min(1, r.calories / day.goal.calories) : 0
          const on = d === date
          return (
            <button
              key={d}
              className={`day ${on ? 'on' : ''} ${future ? 'future' : ''}`}
              disabled={future}
              onClick={() => {
                haptic()
                setDate(d)
              }}
            >
              <span className="dl">{WEEKDAY_LETTERS[parseISO(d).getDay()]}</span>
              <span className="dn">
                <svg width="36" height="36" style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
                  <circle cx="18" cy="18" r="16" fill="none" stroke={r ? 'var(--ring-track)' : 'var(--fill-2)'} strokeWidth="2" strokeDasharray={r ? undefined : '2.5 3'} />
                  {r && (
                    <circle cx="18" cy="18" r="16" fill="none" stroke={pct >= 1.05 ? 'var(--bad)' : 'var(--label)'} strokeWidth="2.2" strokeLinecap="round" strokeDasharray={2 * Math.PI * 16} strokeDashoffset={2 * Math.PI * 16 * (1 - pct)} />
                  )}
                </svg>
                {parseISO(d).getDate()}
              </span>
            </button>
          )
        })}
      </div>

      {date !== today && (
        <div className="row between" style={{ margin: '-4px 2px 10px' }}>
          <span className="headline">{fmtDay(date)}</span>
          <button className="link-btn" style={{ padding: 0, fontSize: 15 }} onClick={() => setDate(today)}>
            Back to today
          </button>
        </div>
      )}

      {/* Calories card */}
      <motion.button
        className="card"
        style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '22px 22px', textAlign: 'left' }}
        whileTap={{ scale: 0.985 }}
        onClick={() => {
          haptic()
          setShowEaten((x) => !x)
        }}
      >
        <div>
          <div className="round num" style={{ fontSize: 46, fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1, color: over && !showEaten ? 'var(--bad)' : undefined }}>
            <AnimatedNumber value={showEaten ? day.eaten.calories : Math.abs(calLeft)} />
          </div>
          <div className="subhead secondary" style={{ marginTop: 8 }}>
            {showEaten ? (
              <>Eaten of {fmtNum(day.goal.calories)}</>
            ) : over ? (
              'Calories over'
            ) : (
              <>
                Calories left
              </>
            )}
          </div>
          {day.burnedAdded > 0 && (
            <div className="chip" style={{ marginTop: 10 }}>
              <Icon name="flame" size={12} fill />+{fmtNum(day.burnedAdded)} from exercise
            </div>
          )}
        </div>
        <Ring value={progress} size={104} stroke={10} color={over ? 'var(--bad)' : 'var(--label)'}>
          <Icon name="flame" size={28} fill style={{ color: over ? 'var(--bad)' : 'var(--label)' }} />
        </Ring>
      </motion.button>

      {/* Macros */}
      {s.home.macros && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginTop: 10 }}>
          {MACROS.map((m) => {
            const left = (day.left as any)[m.key] as number
            const goal = (day.goal as any)[m.key] as number
            const eaten = (day.eaten as any)[m.key] as number
            const overM = left < 0
            return (
              <button key={m.key} className="tile pressable" style={{ textAlign: 'left', padding: '14px 12px 12px' }} onClick={() => setShowEaten((x) => !x)}>
                <div className="title-3 round num" style={{ fontWeight: 700 }}>
                  <AnimatedNumber value={showEaten ? eaten : Math.abs(left)} />
                  <span style={{ fontSize: 15, fontWeight: 600 }}>g</span>
                </div>
                <div className="caption secondary" style={{ marginTop: 2, whiteSpace: 'nowrap' }}>
                  {showEaten ? `of ${goal}g` : `${m.label} ${overM ? 'over' : 'left'}`}
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
                  <Ring value={goal ? eaten / goal : 0} size={62} stroke={6.5} color={m.color}>
                    <Icon name={m.icon} size={18} fill={m.icon !== 'wheat'} style={{ color: m.color }} stroke={m.icon === 'wheat' ? 1.8 : 1.2} />
                  </Ring>
                </div>
              </button>
            )
          })}
        </div>
      )}

      {s.home.micros && (
        <div className="card tight" style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {[
            ['Fiber', fmtG(day.eaten.fiber)],
            ['Sugar', fmtG(day.eaten.sugar)],
            ['Sodium', `${fmtNum(day.eaten.sodium)}mg`],
          ].map(([k, v]) => (
            <div key={k} className="center">
              <div className="headline num">{v}</div>
              <div className="caption secondary">{k}</div>
            </div>
          ))}
        </div>
      )}

      {/* Activity */}
      {s.home.burned && (
        <div className="card tight row gap-12" style={{ marginTop: 10 }}>
          <span className="row-icon" style={{ width: 44, height: 44, borderRadius: 14, background: 'rgba(255,159,10,0.14)', color: 'var(--warn)' }}>
            <Icon name="flame" size={22} fill />
          </span>
          <div className="grow">
            <div className="headline num">{fmtNum(day.burned)} kcal burned</div>
            <div className="footnote secondary">
              {day.steps != null ? `${fmtNum(day.steps)} steps · ` : ''}
              {s.addBurned ? `${s.addBurnedPct}% added to your budget` : 'Not added to your budget'}
            </div>
          </div>
          {s.health.enabled && date === today && (
            <button
              className="btn tinted small"
              style={{ color: 'var(--health)' }}
              onClick={() => {
                haptic()
                syncHealthFromClipboard(ui, s.units)
              }}
            >
              <Icon name="heart" size={15} fill />
              Sync
            </button>
          )}
        </div>
      )}

      {/* Weigh-in due */}
      <AnimatePresence>
        {due && date === today && (
          <motion.button
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="card tight row gap-12"
            style={{ marginTop: 10, width: '100%', textAlign: 'left', overflow: 'hidden' }}
            onClick={() => ui.openSheet((c) => <WeighInSheet close={c} weekly />)}
          >
            <span className="row-icon" style={{ width: 44, height: 44, borderRadius: 14, background: 'var(--accent)', color: 'var(--on-accent)' }}>
              <Icon name="scale" size={22} />
            </span>
            <div className="grow">
              <div className="headline">Time for your weekly weigh-in</div>
              <div className="footnote secondary">Keeps your daily target accurate</div>
            </div>
            <Icon name="chev-r" size={16} stroke={2.4} style={{ color: 'var(--label-3)' }} />
          </motion.button>
        )}
      </AnimatePresence>

      {/* Log */}
      <div className="section-title">
        <span>{date === today ? 'Today' : fmtDay(date)}</span>
        {!!items.length && <small className="num">{fmtNum(day.eaten.calories)} kcal eaten</small>}
      </div>

      {!items.length ? (
        <div className="card empty" style={{ padding: '30px 20px' }}>
          <EmptyPlate />
          <div className="headline" style={{ marginTop: 10 }}>
            {date === today ? `${greeting}${profileName ? ', ' + profileName.split(' ')[0] : ''}` : 'Nothing logged'}
          </div>
          <div className="subhead secondary" style={{ maxWidth: 260 }}>
            Tap <b>+</b> to scan your meal, search for a food or log a workout.
          </div>
        </div>
      ) : (
        <motion.div layout className="stack" style={{ gap: 10 }}>
          <AnimatePresence initial={false}>
            {items.map((it) =>
              it.kind === 'food' ? (
                <motion.div key={it.e.id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={spring}>
                  <FoodCard e={it.e} onOpen={() => ui.openSheet((c) => <FoodSheet entryId={it.e.id} close={c} />, { full: true })} />
                </motion.div>
              ) : (
                <motion.div key={it.w.id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={spring}>
                  <WorkoutCard w={it.w} onOpen={() => ui.openSheet((c) => <WorkoutSheet date={date} existing={it.w} close={c} />, { full: true })} />
                </motion.div>
              ),
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </div>
  )
}

function FoodCard({ e, onOpen }: { e: Entry; onOpen: () => void }) {
  const t = totals(e)
  const analyzing = e.status === 'analyzing'
  return (
    <button className="log-item pressable" onClick={onOpen}>
      <div className="food-thumb">
        {e.photo ? <Photo blob={e.photo} /> : <Icon name={e.source === 'describe' ? 'text' : 'fork'} size={28} stroke={1.8} />}
        {analyzing && e.photo && <ScanOverlayMini />}
      </div>
      <div className="grow" style={{ minWidth: 0 }}>
        {analyzing ? (
          <div className="stack" style={{ gap: 7 }}>
            <div className="row between">
              <span className="headline" style={{ fontSize: 15 }}>Analyzing your meal</span>
              <span className="li-time">{fmtTime(e.time)}</span>
            </div>
            <div className="skeleton" style={{ height: 12, width: '80%' }} />
            <div className="skeleton" style={{ height: 12, width: '55%' }} />
          </div>
        ) : e.status === 'error' ? (
          <div>
            <div className="li-top">
              <span className="li-name">Couldn’t analyze</span>
              <span className="li-time">{fmtTime(e.time)}</span>
            </div>
            <div className="footnote secondary" style={{ marginTop: 4 }}>{e.error}</div>
            <span
              role="button"
              className="link-btn bold"
              style={{ fontSize: 15, padding: '6px 0 0', display: 'inline-block' }}
              onClick={(ev) => {
                ev.stopPropagation()
                runAnalysis(e.id)
              }}
            >
              Try again
            </span>
          </div>
        ) : (
          <>
            <div className="li-top">
              <span className="li-name">{e.name}</span>
              <span className="li-time">{fmtTime(e.time)}</span>
            </div>
            <div className="li-kcal num">
              <Icon name="flame" size={15} fill />
              {fmtNum(t.calories)} kcal
            </div>
            <div className="macros-inline">
              {MACROS.map((m) => (
                <span key={m.key}>
                  <Icon name={m.icon} size={12} fill={m.icon !== 'wheat'} style={{ color: m.color }} />
                  {fmtG((t as any)[m.key])}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    </button>
  )
}

function ScanOverlayMini() {
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <ScanOverlayNoText />
    </div>
  )
}
function ScanOverlayNoText() {
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.3)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <motion.div
        style={{ position: 'absolute', left: 0, right: 0, height: 40, background: 'linear-gradient(to bottom, transparent, rgba(255,255,255,0.35), transparent)' }}
        animate={{ top: ['-40%', '110%'] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
      />
      <div className="spinner" style={{ borderColor: 'rgba(255,255,255,0.3)', borderTopColor: '#fff' }} />
    </div>
  )
}

function WorkoutCard({ w, onOpen }: { w: Workout; onOpen: () => void }) {
  const icon = WORKOUTS.find((x) => x.id === w.type)?.icon || 'pulse'
  return (
    <button className="log-item pressable" onClick={onOpen}>
      <div className="food-thumb" style={{ width: 64, height: 64, background: 'rgba(255,159,10,0.13)', color: 'var(--warn)' }}>
        <Icon name={icon} size={28} fill={icon === 'bolt'} />
      </div>
      <div className="grow">
        <div className="li-top">
          <span className="li-name">{w.name}</span>
          <span className="li-time">{fmtTime(w.time)}</span>
        </div>
        <div className="li-kcal num" style={{ marginBottom: 0 }}>
          <Icon name="flame" size={15} fill style={{ color: 'var(--warn)' }} />
          {fmtNum(w.calories)} kcal burned
        </div>
        <div className="footnote secondary">
          {w.minutes ? `${w.minutes} min` : ''}
          {w.source === 'preset' ? ` · ${w.intensity[0].toUpperCase() + w.intensity.slice(1)}` : ''}
        </div>
      </div>
    </button>
  )
}

function EmptyPlate() {
  return (
    <svg width="92" height="92" viewBox="0 0 92 92" aria-hidden>
      <circle cx="46" cy="46" r="38" fill="var(--fill-2)" />
      <circle cx="46" cy="46" r="26" fill="none" stroke="var(--fill-strong)" strokeWidth="2" />
      <path d="M14 22v14c0 3 2 5 5 5M19 22v40M24 22v14c0 3-2 5-5 5" stroke="var(--label-3)" strokeWidth="2.4" fill="none" strokeLinecap="round" transform="translate(-6 4)" />
      <path d="M80 22c-4 0-7 6-7 14v6h7v22" stroke="var(--label-3)" strokeWidth="2.4" fill="none" strokeLinecap="round" transform="translate(6 4)" />
    </svg>
  )
}

