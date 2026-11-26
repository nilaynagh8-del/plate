import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { motion } from 'motion/react'
import { db, factor, totals, uid, type Entry, type Origin, type SavedFood } from '../db'
import { Icon } from '../ui/Icon'
import { Photo, Segmented, SheetHeader, Stepper, useUI } from '../ui/kit'
import { fmtDay, fmtTime, tsFor } from '../lib/date'
import { fmtG, fmtNum, round } from '../lib/units'
import { hasRecognition, runAnalysis } from '../lib/ai'
import { useSettings } from '../lib/settings'
import { searchFoods, type DbFood } from '../lib/nutrition'
import { haptic } from '../lib/haptics'

export const MACROS = [
  { key: 'protein', label: 'Protein', color: 'var(--protein)', icon: 'bolt' },
  { key: 'carbs', label: 'Carbs', color: 'var(--carbs)', icon: 'wheat' },
  { key: 'fat', label: 'Fat', color: 'var(--fat)', icon: 'drop' },
] as const

/* ---------- Logging helpers ---------- */

export async function logAndAnalyze(e: Partial<Entry> & { date: string }) {
  const id = uid()
  await db.entries.add({
    id,
    time: tsFor(e.date),
    name: e.description?.slice(0, 40) || 'Analyzing…',
    unit: 'serving',
    quantity: 1,
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    source: 'scan',
    status: 'analyzing',
    ...e,
  } as Entry)
  runAnalysis(id)
  return id
}

export async function logFood(e: Partial<Entry> & { date: string; name: string }) {
  const id = uid()
  await db.entries.add({
    id,
    time: tsFor(e.date),
    unit: 'serving',
    quantity: 1,
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    source: 'manual',
    status: 'done',
    ...e,
  } as Entry)
  if (e.savedId) {
    const sv = await db.saved.get(e.savedId)
    if (sv) await db.saved.update(sv.id, { uses: (sv.uses || 0) + 1, lastUsed: Date.now() })
  }
  return id
}

/* ---------- Origin / context form (shared by scan + describe) ---------- */

export interface Context {
  origin: Origin
  restaurant: string
  note: string
}

export function ContextForm({ value, onChange, dark }: { value: Context; onChange: (c: Context) => void; dark?: boolean }) {
  const fieldStyle = dark ? { background: 'rgba(255,255,255,0.12)', color: '#fff', colorScheme: 'dark' as const } : undefined
  return (
    <div className="stack" style={{ gap: 10 }}>
      <Segmented
        large
        value={value.origin}
        onChange={(o) => onChange({ ...value, origin: o })}
        options={[
          { value: 'homemade', label: <span className="row gap-6" style={{ justifyContent: 'center' }}><Icon name="house" size={16} />Homemade</span> },
          { value: 'restaurant', label: <span className="row gap-6" style={{ justifyContent: 'center' }}><Icon name="store" size={16} />Restaurant</span> },
          { value: 'packaged', label: <span className="row gap-6" style={{ justifyContent: 'center' }}><Icon name="box" size={16} />Packaged</span> },
        ]}
        className={dark ? 'on-dark' : ''}
      />
      {value.origin === 'restaurant' && (
        <input
          className="field"
          placeholder="Restaurant name, e.g. Chipotle"
          value={value.restaurant}
          onChange={(e) => onChange({ ...value, restaurant: e.target.value })}
          style={fieldStyle}
          autoComplete="off"
        />
      )}
      <input
        className="field"
        placeholder={value.origin === 'packaged' ? 'Brand or product (optional)' : 'Anything to know? e.g. ate half, extra sauce'}
        value={value.note}
        onChange={(e) => onChange({ ...value, note: e.target.value })}
        style={fieldStyle}
        autoComplete="off"
      />
    </div>
  )
}

/* ---------- Describe a meal ---------- */

export function DescribeSheet({ date, initial = '', close }: { date: string; initial?: string; close: () => void }) {
  const ui = useUI()
  const s = useSettings()
  const [text, setText] = useState(initial)
  const [ctx, setCtx] = useState<Context>({ origin: 'homemade', restaurant: '', note: '' })
  const ready = hasRecognition(s)
  const submit = async () => {
    if (!text.trim()) return
    haptic()
    await logAndAnalyze({
      date,
      description: text.trim(),
      origin: ctx.origin,
      restaurant: ctx.restaurant.trim() || undefined,
      userNote: ctx.note.trim() || undefined,
      source: 'describe',
    })
    close()
    ui.toast('Estimating nutrition…', 'clock')
  }
  return (
    <>
      <SheetHeader title="Describe a meal" />
      <div className="sheet-body stack" style={{ gap: 14 }}>
        <textarea
          className="field"
          autoFocus
          placeholder="e.g. Two scrambled eggs, a slice of sourdough toast with butter and a latte with oat milk"
          value={text}
          onChange={(e) => setText(e.target.value)}
          style={{ minHeight: 120 }}
        />
        <ContextForm value={ctx} onChange={setCtx} />
        {!ready && (
          <div className="notice">
            <Icon name="info" size={18} />
            <span>Connect food recognition in Settings to estimate meals from a description.</span>
          </div>
        )}
      </div>
      <div className="sheet-foot">
        <button className="btn primary block" disabled={!text.trim() || !ready} onClick={submit}>
          Log meal
        </button>
      </div>
    </>
  )
}

/* ---------- Food details / editor ---------- */

type Draft = Partial<Entry> & { date: string; name: string }

export function FoodSheet({ entryId, draft, close }: { entryId?: string; draft?: Draft; close: () => void }) {
  const ui = useUI()
  const s = useSettings()
  const live = useLiveQuery(() => (entryId ? db.entries.get(entryId) : undefined), [entryId])
  const [local, setLocal] = useState<Draft | undefined>(draft)
  const e = (entryId ? live : local) as Entry | undefined
  const [name, setName] = useState('')
  const [fixing, setFixing] = useState(false)
  const [fixText, setFixText] = useState('')
  const nameInit = useRef(false)

  useEffect(() => {
    if (e && !nameInit.current && e.status !== 'analyzing') {
      setName(e.name)
      nameInit.current = true
    }
    if (e?.status === 'done' && e.name !== name && document.activeElement?.id !== 'food-name') setName(e.name)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e?.name, e?.status])

  if (!e) return <div style={{ height: 300 }} />

  const patch = (p: Partial<Entry>) => {
    if (entryId) db.entries.update(entryId, p)
    else setLocal((x) => ({ ...(x as Draft), ...p }))
  }
  const f = factor({ unit: e.unit || 'serving', quantity: e.quantity ?? 1 })
  const t = totals({ ...e, unit: e.unit || 'serving', quantity: e.quantity ?? 1 })
  const setTotal = (key: keyof Entry, total: number) => patch({ [key]: f > 0 ? total / f : total } as any)
  const analyzing = e.status === 'analyzing'

  const toggleSave = async () => {
    haptic()
    if (e.savedId) {
      await db.saved.delete(e.savedId)
      patch({ savedId: undefined })
      ui.toast('Removed from saved')
    } else {
      const id = uid()
      const sv: SavedFood = {
        id,
        name: name || e.name,
        unit: e.unit,
        quantity: e.quantity,
        servingLabel: e.servingLabel,
        calories: e.calories,
        protein: e.protein,
        carbs: e.carbs,
        fat: e.fat,
        fiber: e.fiber,
        sugar: e.sugar,
        sodium: e.sodium,
        items: e.items,
        healthScore: e.healthScore,
        photo: e.photo,
        uses: 1,
        lastUsed: Date.now(),
      }
      await db.saved.add(sv)
      patch({ savedId: id })
      ui.toast('Saved for quick logging', 'bookmark')
    }
  }

  const remove = async () => {
    if (!entryId) return close()
    if (await ui.confirm({ title: `Delete “${e.name}”?`, confirm: 'Delete', destructive: true })) {
      await db.entries.delete(entryId)
      close()
    }
  }

  const removeItem = (i: number) => {
    const it = e.items![i]
    const items = e.items!.filter((_, j) => j !== i)
    patch({
      items,
      calories: Math.max(0, e.calories - it.calories),
      protein: Math.max(0, e.protein - it.protein),
      carbs: Math.max(0, e.carbs - it.carbs),
      fat: Math.max(0, e.fat - it.fat),
    })
  }

  const fix = async () => {
    if (!entryId || !fixText.trim()) return
    setFixing(false)
    runAnalysis(entryId, { correction: fixText.trim() })
    setFixText('')
    ui.toast('Updating estimate…', 'sync')
  }

  const canFix = !!entryId && hasRecognition(s) && (!!e.photo || !!e.description) && e.status !== 'analyzing'

  return (
    <>
      <SheetHeader
        title={entryId ? fmtDay(e.date) : 'Add food'}
        left={
          entryId && e.status === 'done' ? (
            <button className="icon-btn" onClick={toggleSave} aria-label="Save food">
              <Icon name="bookmark" size={17} stroke={2.2} fill={!!e.savedId} />
            </button>
          ) : undefined
        }
      />
      <div className="sheet-body stack" style={{ gap: 14 }}>
        {e.photo && (
          <div style={{ height: 230, borderRadius: 22, overflow: 'hidden', position: 'relative', background: 'var(--fill-2)' }}>
            <Photo blob={e.photo} />
            {analyzing && <ScanOverlay />}
          </div>
        )}

        <div>
          <div className="row between gap-8">
            <div className="chip">
              <Icon name="clock" size={13} stroke={2.2} />
              {fmtTime(e.time || Date.now())}
            </div>
            {e.restaurant && (
              <div className="chip">
                <Icon name="store" size={13} stroke={2.2} />
                {e.restaurant}
              </div>
            )}
          </div>
          {analyzing ? (
            <div className="stack" style={{ gap: 8, marginTop: 12 }}>
              <div className="skeleton" style={{ height: 26, width: '70%' }} />
              <div className="skeleton" style={{ height: 16, width: '40%' }} />
            </div>
          ) : (
            <>
              <input
                id="food-name"
                className="title-2"
                value={name}
                placeholder="Food name"
                onChange={(ev) => setName(ev.target.value)}
                onBlur={() => name.trim() && name !== e.name && patch({ name: name.trim() })}
                style={{ border: 0, outline: 'none', background: 'none', width: '100%', padding: '10px 0 0', color: 'var(--label)' }}
              />
              {e.servingLabel && <div className="subhead secondary" style={{ marginTop: 2 }}>{e.servingLabel}</div>}
            </>
          )}
        </div>

        {e.status === 'error' && (
          <div className="notice" style={{ background: 'rgba(255,59,48,0.1)' }}>
            <Icon name="warn" size={18} style={{ color: 'var(--bad)' }} />
            <span className="grow">{e.error}</span>
            <button className="link-btn bold" style={{ padding: 0 }} onClick={() => entryId && runAnalysis(entryId)}>
              Retry
            </button>
          </div>
        )}

        {/* Quantity */}
        <div className="card tight row between">
          <span className="headline">{e.unit === 'g' ? 'Amount' : 'Servings'}</span>
          {e.unit === 'g' ? (
            <div className="row gap-8">
              <NumberInput value={e.quantity} onCommit={(v) => patch({ quantity: Math.max(1, v) })} width={80} align="right" />
              <span className="secondary">g</span>
            </div>
          ) : (
            <Stepper value={e.quantity ?? 1} min={0.25} step={(e.quantity ?? 1) <= 1 ? 0.25 : 0.5} max={20} onChange={(v) => patch({ quantity: v })} format={(v) => (v % 1 ? String(round(v, 2)) : String(v))} />
          )}
        </div>

        {/* Calories */}
        <div className="card row gap-16">
          <div className="row-icon" style={{ width: 54, height: 54, borderRadius: 16, background: 'var(--fill-2)', color: 'var(--label)' }}>
            <Icon name="flame" size={26} fill />
          </div>
          <div className="grow">
            <div className="subhead secondary">Calories</div>
            {analyzing ? (
              <div className="skeleton" style={{ height: 34, width: 120, marginTop: 4 }} />
            ) : (
              <NumberInput big value={Math.round(t.calories)} onCommit={(v) => setTotal('calories', v)} />
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          {MACROS.map((m) => (
            <div key={m.key} className="tile">
              <div className="row gap-6 footnote secondary">
                <Icon name={m.icon} size={14} fill={m.icon !== 'wheat'} style={{ color: m.color }} />
                {m.label}
              </div>
              {analyzing ? (
                <div className="skeleton" style={{ height: 24, width: 50, marginTop: 8 }} />
              ) : (
                <div className="row" style={{ alignItems: 'baseline', marginTop: 4 }}>
                  <NumberInput value={round((t as any)[m.key], 1)} onCommit={(v) => setTotal(m.key as any, v)} fit />
                  <span className="subhead secondary">g</span>
                </div>
              )}
            </div>
          ))}
        </div>

        {e.healthScore != null && !analyzing && (
          <div className="card tight">
            <div className="row between">
              <span className="row gap-8 headline">
                <Icon name="heart" size={18} fill style={{ color: 'var(--health)' }} />
                Health score
              </span>
              <span className="headline num">{e.healthScore}/10</span>
            </div>
            <div className="score-track" style={{ marginTop: 10 }}>
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${e.healthScore * 10}%` }}
                transition={{ duration: 0.9, ease: [0.32, 0.72, 0, 1] }}
                style={{ height: '100%', borderRadius: 3, background: e.healthScore >= 7 ? 'var(--good)' : e.healthScore >= 4 ? 'var(--warn)' : 'var(--bad)' }}
              />
            </div>
          </div>
        )}

        {!!e.items?.length && !analyzing && (
          <div>
            <div className="section-title" style={{ marginTop: 6 }}>Ingredients</div>
            <div className="group">
              {e.items.map((it, i) => (
                <div key={i} className="list-row">
                  <span className="label">
                    {it.name}
                    {it.amount && <span className="sub">{it.amount}</span>}
                  </span>
                  <span className="value num">{fmtNum(it.calories * f)} kcal</span>
                  <button className="icon-btn plain" style={{ color: 'var(--label-3)', marginRight: -8 }} onClick={() => removeItem(i)} aria-label={`Remove ${it.name}`}>
                    <Icon name="x" size={15} stroke={2.4} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {!analyzing && (
          <div className="group">
            {(['fiber', 'sugar', 'sodium'] as const).map((k) => (
              <div key={k} className="list-row">
                <span className="label" style={{ textTransform: 'capitalize' }}>{k}</span>
                <NumberInput value={round((t as any)[k] || 0, k === 'sodium' ? 0 : 1)} onCommit={(v) => setTotal(k, v)} width={80} align="right" muted />
                <span className="secondary" style={{ width: 26 }}>{k === 'sodium' ? 'mg' : 'g'}</span>
              </div>
            ))}
          </div>
        )}

        {(e.notes || !!e.sources?.length) && !analyzing && (
          <div className="footnote secondary" style={{ padding: '0 4px', lineHeight: 1.45 }}>
            {e.notes}
            {!!e.sources?.length && (
              <div className="row gap-8" style={{ flexWrap: 'wrap', marginTop: 8 }}>
                {e.sources.map((src) => (
                  <a key={src.url} className="chip" href={src.url} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>
                    <Icon name="link" size={12} stroke={2.2} />
                    {hostname(src.title || src.url)}
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        {canFix && (
          fixing ? (
            <div className="card tight stack" style={{ gap: 10 }}>
              <input
                className="field"
                autoFocus
                placeholder="What’s off? e.g. it was a large, no cheese"
                value={fixText}
                onChange={(ev) => setFixText(ev.target.value)}
                onKeyDown={(ev) => ev.key === 'Enter' && fix()}
              />
              <div className="row gap-8">
                <button className="btn secondary medium grow" onClick={() => setFixing(false)}>Cancel</button>
                <button className="btn primary medium grow" disabled={!fixText.trim()} onClick={fix}>Update</button>
              </div>
            </div>
          ) : (
            <button className="btn secondary block medium" onClick={() => setFixing(true)}>
              <Icon name="edit" size={18} />
              Fix results
            </button>
          )
        )}

        {entryId && (
          <button className="btn destructive block medium" onClick={remove}>
            <Icon name="trash" size={18} />
            Delete
          </button>
        )}
      </div>
      <div className="sheet-foot">
        {entryId ? (
          <button className="btn primary block" onClick={close}>Done</button>
        ) : (
          <button
            className="btn primary block"
            disabled={!name.trim() && !e.name}
            onClick={async () => {
              haptic()
              await logFood({ ...(local as Draft), name: name.trim() || e.name })
              close()
              ui.toast('Logged', 'check')
            }}
          >
            Log food
          </button>
        )}
      </div>
    </>
  )
}

function hostname(s: string) {
  try {
    return new URL(s).hostname.replace(/^www\./, '')
  } catch {
    return s.replace(/^www\./, '').slice(0, 30)
  }
}

export function ScanOverlay() {
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <motion.div
        style={{ position: 'absolute', left: 0, right: 0, height: 90, background: 'linear-gradient(to bottom, transparent, rgba(255,255,255,0.28), transparent)' }}
        animate={{ top: ['-30%', '110%'] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
      />
      <div className="row gap-8" style={{ color: '#fff', fontWeight: 600, fontSize: 15, position: 'relative' }}>
        <div className="spinner" style={{ borderColor: 'rgba(255,255,255,0.3)', borderTopColor: '#fff' }} />
        Analyzing
      </div>
    </div>
  )
}

/** A number that looks like text and edits in place */
export function NumberInput({
  value,
  onCommit,
  big,
  width,
  align = 'left',
  muted,
  fit,
}: {
  fit?: boolean
  value: number
  onCommit: (v: number) => void
  big?: boolean
  width?: number
  align?: 'left' | 'right'
  muted?: boolean
}) {
  const [v, setV] = useState(String(value))
  const [focus, setFocus] = useState(false)
  useEffect(() => {
    if (!focus) setV(String(value))
  }, [value, focus])
  return (
    <input
      inputMode="decimal"
      value={focus ? v : big ? Number(value).toLocaleString() : String(value)}
      onFocus={(ev) => {
        setFocus(true)
        setV(String(value))
        setTimeout(() => ev.target.select(), 0)
      }}
      onChange={(ev) => setV(ev.target.value.replace(/[^\d.]/g, ''))}
      onBlur={() => {
        setFocus(false)
        const n = parseFloat(v)
        if (isFinite(n) && n !== value) onCommit(n)
      }}
      onKeyDown={(ev) => ev.key === 'Enter' && (ev.target as HTMLInputElement).blur()}
      className={`num ${big ? 'round' : ''}`}
      style={{
        border: 0,
        outline: 'none',
        background: 'none',
        padding: 0,
        width: fit ? `${Math.max(1, (focus ? v : big ? Number(value).toLocaleString() : String(value)).length) + 0.4}ch` : width ?? '100%',
        marginRight: fit ? 2 : undefined,
        textAlign: align,
        fontSize: big ? 34 : 20,
        fontWeight: big ? 700 : 600,
        color: muted ? 'var(--label-2)' : 'var(--label)',
        letterSpacing: big ? '-0.02em' : undefined,
      }}
    />
  )
}

/* ---------- Search ---------- */

export function SearchSheet({ date, close }: { date: string; close: () => void }) {
  const ui = useUI()
  const s = useSettings()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<DbFood[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const saved = useLiveQuery(() => db.saved.orderBy('lastUsed').reverse().limit(50).toArray(), [], [] as SavedFood[]) || []
  const recent =
    useLiveQuery(
      async () => {
        const all = await db.entries.orderBy('time').reverse().limit(200).toArray()
        const seen = new Set<string>()
        return all.filter((x) => x.status === 'done' && !seen.has(x.name.toLowerCase()) && seen.add(x.name.toLowerCase())).slice(0, 20)
      },
      [],
      [] as Entry[],
    ) || []

  useEffect(() => {
    const query = q.trim()
    setErr('')
    if (query.length < 2) {
      setResults(null)
      return
    }
    const ac = new AbortController()
    setLoading(true)
    const t = setTimeout(async () => {
      try {
        setResults(await searchFoods(query, s.usdaKey, ac.signal))
      } catch (e: any) {
        if (e?.name !== 'AbortError') setErr(e?.message || 'Search failed')
      } finally {
        setLoading(false)
      }
    }, 380)
    return () => {
      clearTimeout(t)
      ac.abort()
    }
  }, [q, s.usdaKey])

  const ql = q.trim().toLowerCase()
  const localSaved = ql ? saved.filter((x) => x.name.toLowerCase().includes(ql)) : saved.slice(0, 8)
  const localRecent = ql ? recent.filter((x) => x.name.toLowerCase().includes(ql)) : recent.slice(0, 10)

  const openDraft = (d: Draft) => {
    close()
    ui.openSheet((c) => <FoodSheet draft={d} close={c} />, { full: true })
  }
  const fromSaved = (x: SavedFood) =>
    openDraft({ date, name: x.name, unit: x.unit, quantity: x.quantity, servingLabel: x.servingLabel, calories: x.calories, protein: x.protein, carbs: x.carbs, fat: x.fat, fiber: x.fiber, sugar: x.sugar, sodium: x.sodium, items: x.items, healthScore: x.healthScore, photo: x.photo, source: 'saved', savedId: x.id })
  const fromRecent = (x: Entry) =>
    openDraft({ date, name: x.name, unit: x.unit, quantity: x.quantity, servingLabel: x.servingLabel, calories: x.calories, protein: x.protein, carbs: x.carbs, fat: x.fat, fiber: x.fiber, sugar: x.sugar, sodium: x.sodium, items: x.items, healthScore: x.healthScore, photo: x.photo, source: 'search', restaurant: x.restaurant })
  const fromDb = (x: DbFood) =>
    openDraft({ date, name: x.brand ? `${x.name}` : x.name, unit: 'g', quantity: x.quantity, servingLabel: [x.brand, x.servingLabel || 'per 100 g base'].filter(Boolean).join(' · '), calories: x.calories, protein: x.protein, carbs: x.carbs, fat: x.fat, fiber: x.fiber, sugar: x.sugar, sodium: x.sodium, source: 'search', sources: [{ title: x.source, url: x.source === 'USDA' ? 'https://fdc.nal.usda.gov' : 'https://world.openfoodfacts.org' }] })

  const quickLog = async (x: SavedFood) => {
    haptic()
    await logFood({ date, name: x.name, unit: x.unit, quantity: x.quantity, servingLabel: x.servingLabel, calories: x.calories, protein: x.protein, carbs: x.carbs, fat: x.fat, fiber: x.fiber, sugar: x.sugar, sodium: x.sodium, items: x.items, healthScore: x.healthScore, photo: x.photo, source: 'saved', savedId: x.id })
    ui.toast(`Logged ${x.name}`, 'check')
  }

  return (
    <>
      <SheetHeader title="Log food" />
      <div style={{ padding: '0 18px 10px' }}>
        <div style={{ position: 'relative' }}>
          <Icon name="search" size={18} style={{ position: 'absolute', left: 14, top: 18, color: 'var(--label-2)' }} />
          <input className="field" autoFocus placeholder="Search foods, brands, meals" value={q} onChange={(e) => setQ(e.target.value)} style={{ paddingLeft: 42 }} />
        </div>
      </div>
      <div className="sheet-body stack" style={{ gap: 0 }}>
        {ql && (
          <div className="group" style={{ marginBottom: 6 }}>
            {hasRecognition(s) && (
              <Row2
                icon="flame"
                title={`Estimate “${q.trim()}”`}
                sub="Works for restaurant dishes and home recipes"
                onClick={() => {
                  close()
                  ui.openSheet((c) => <DescribeSheet date={date} initial={q.trim()} close={c} />)
                }}
              />
            )}
            <Row2 icon="edit" title={`Create “${q.trim()}” manually`} sub="Enter calories and macros yourself" onClick={() => openDraft({ date, name: q.trim(), source: 'manual', unit: 'serving', quantity: 1, calories: 0, protein: 0, carbs: 0, fat: 0 })} />
          </div>
        )}

        {!!localSaved.length && (
          <>
            <div className="group-header">Saved</div>
            <div className="group">
              {localSaved.map((x) => (
                <FoodRow
                  key={x.id}
                  name={x.name}
                  sub={`${fmtNum(totals(x).calories)} kcal${x.servingLabel ? ' · ' + x.servingLabel : ''}`}
                  photo={x.photo}
                  onClick={() => fromSaved(x)}
                  action={
                    <button className="icon-btn" onClick={(ev) => { ev.stopPropagation(); quickLog(x) }} aria-label={`Log ${x.name}`}>
                      <Icon name="plus" size={17} stroke={2.6} />
                    </button>
                  }
                />
              ))}
            </div>
          </>
        )}

        {!!localRecent.length && (
          <>
            <div className="group-header">Recent</div>
            <div className="group">
              {localRecent.map((x) => (
                <FoodRow key={x.id} name={x.name} sub={`${fmtNum(totals(x).calories)} kcal · ${fmtDay(x.date)}`} photo={x.photo} onClick={() => fromRecent(x)} />
              ))}
            </div>
          </>
        )}

        {ql.length >= 2 && (
          <>
            <div className="group-header">Food database</div>
            {loading && !results ? (
              <div className="group">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="list-row" style={{ height: 62 }}>
                    <div className="grow stack" style={{ gap: 6 }}>
                      <div className="skeleton" style={{ height: 14, width: `${60 - i * 8}%` }} />
                      <div className="skeleton" style={{ height: 11, width: '30%' }} />
                    </div>
                  </div>
                ))}
              </div>
            ) : err ? (
              <div className="footnote secondary" style={{ padding: '6px 18px' }}>{err}</div>
            ) : results && !results.length ? (
              <div className="footnote secondary" style={{ padding: '6px 18px' }}>No matches in the database.</div>
            ) : results ? (
              <div className="group">
                {results.map((x) => {
                  const kcal = (x.calories * x.quantity) / 100
                  return (
                    <FoodRow
                      key={x.id}
                      name={x.name}
                      sub={`${fmtNum(kcal)} kcal · ${x.quantity === 100 && !x.servingLabel ? '100 g' : x.servingLabel || `${x.quantity} g`}${x.brand ? ' · ' + x.brand : ''}`}
                      imageUrl={x.image}
                      onClick={() => fromDb(x)}
                    />
                  )
                })}
              </div>
            ) : null}
            <div className="footnote tertiary" style={{ padding: '10px 18px' }}>Results from USDA FoodData Central and Open Food Facts.</div>
          </>
        )}

        {!ql && !localSaved.length && !localRecent.length && (
          <div className="empty">
            <Icon name="search" size={30} style={{ color: 'var(--label-3)' }} />
            <div className="headline" style={{ marginTop: 6 }}>Search for anything</div>
            <div className="subhead secondary">Generic foods, packaged products and your own saved meals.</div>
          </div>
        )}
      </div>
    </>
  )
}

function Row2({ icon, title, sub, onClick }: { icon: string; title: string; sub: string; onClick: () => void }) {
  return (
    <button className="list-row has-icon" onClick={onClick}>
      <span className="row-icon" style={{ background: 'var(--fill)', color: 'var(--label)' }}>
        <Icon name={icon} size={17} fill={icon === 'flame'} />
      </span>
      <span className="label">
        {title}
        <span className="sub">{sub}</span>
      </span>
      <Icon name="chev-r" size={16} stroke={2.4} className="chev" />
    </button>
  )
}

export function FoodRow({ name, sub, photo, imageUrl, onClick, action }: { name: string; sub: ReactNode; photo?: Blob; imageUrl?: string; onClick: () => void; action?: ReactNode }) {
  return (
    <button className="list-row has-icon" onClick={onClick} style={{ minHeight: 62 }}>
      <span className="row-icon" style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--fill-2)', color: 'var(--label-2)', overflow: 'hidden', marginLeft: -4 }}>
        {photo ? <Photo blob={photo} /> : imageUrl ? <img src={imageUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Icon name="fork" size={18} />}
      </span>
      <span className="label" style={{ padding: '11px 0' }}>
        <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
        <span className="sub" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</span>
      </span>
      {action}
    </button>
  )
}

