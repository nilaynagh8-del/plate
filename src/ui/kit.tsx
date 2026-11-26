import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { AnimatePresence, motion, useDragControls, type DragControls } from 'motion/react'
import { Icon } from './Icon'
import { haptic } from '../lib/haptics'

export const spring = { type: 'spring', damping: 34, stiffness: 360, mass: 0.9 } as const

/* ---------------- Ring ---------------- */
export function Ring({
  value,
  size = 100,
  stroke = 9,
  color = 'var(--label)',
  children,
  track = 'var(--ring-track)',
  duration = 1,
}: {
  duration?: number
  value: number
  size?: number
  stroke?: number
  color?: string
  track?: string
  children?: ReactNode
}) {
  const [v, setV] = useState(0)
  useEffect(() => {
    const t = requestAnimationFrame(() => setV(value))
    return () => cancelAnimationFrame(t)
  }, [value])
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const p = Math.max(0, Math.min(1, v))
  return (
    <div style={{ width: size, height: size, position: 'relative', flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - p)}
          style={{ transition: `stroke-dashoffset ${duration}s cubic-bezier(0.32,0.72,0,1), stroke 0.3s`, opacity: p > 0.001 ? 1 : 0 }}
        />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{children}</div>
    </div>
  )
}

/* ---------------- Animated number ---------------- */
export function AnimatedNumber({ value, format = (n: number) => Math.round(n).toLocaleString() }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(value)
  const from = useRef(value)
  useEffect(() => {
    const start = performance.now()
    const a = from.current
    const b = value
    if (a === b) return
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / 650)
      const e = 1 - Math.pow(1 - k, 3)
      setShown(a + (b - a) * e)
      if (k < 1) raf = requestAnimationFrame(tick)
      else from.current = b
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      from.current = b
    }
  }, [value])
  return <>{format(shown)}</>
}

/* ---------------- Controls ---------------- */
export function Switch({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      className={`switch ${on ? 'on' : ''}`}
      style={{ opacity: disabled ? 0.4 : 1 }}
      onClick={(e) => {
        e.stopPropagation()
        if (disabled) return
        haptic()
        onChange(!on)
      }}
    />
  )
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  large,
  style,
  className = '',
}: {
  className?: string
  options: { value: T; label: ReactNode }[]
  value: T
  onChange: (v: T) => void
  large?: boolean
  style?: CSSProperties
}) {
  const idx = Math.max(0, options.findIndex((o) => o.value === value))
  const pad = large ? 3 : 2
  return (
    <div className={`segmented ${large ? 'large' : ''} ${className}`} style={style}>
      <motion.div
        className="thumb"
        initial={false}
        animate={{ left: `calc(${(idx / options.length) * 100}% + ${pad}px)` }}
        transition={spring}
        style={{ width: `calc(${100 / options.length}% - ${pad * 2}px)` }}
      />
      {options.map((o) => (
        <button
          key={String(o.value)}
          className={o.value === value ? 'on' : ''}
          onClick={() => {
            if (o.value !== value) haptic()
            onChange(o.value)
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Stepper({
  value,
  onChange,
  step = 1,
  min = 0,
  max = 9999,
  format = (n: number) => String(n),
}: {
  value: number
  onChange: (v: number) => void
  step?: number
  min?: number
  max?: number
  format?: (n: number) => string
}) {
  const set = (v: number) => {
    const r = Math.round(v * 100) / 100
    if (r < min || r > max) return
    haptic()
    onChange(r)
  }
  return (
    <div className="stepper">
      <button aria-label="Decrease" onClick={() => set(value - step)}>
        <Icon name="minus" size={18} />
      </button>
      <span className="val">{format(value)}</span>
      <button aria-label="Increase" onClick={() => set(value + step)}>
        <Icon name="plus" size={18} />
      </button>
    </div>
  )
}

/* ---------------- Grouped list ---------------- */
export function Group({ header, footer, children, style }: { header?: ReactNode; footer?: ReactNode; children: ReactNode; style?: CSSProperties }) {
  return (
    <div style={style}>
      {header && <div className="group-header">{header}</div>}
      <div className="group">{children}</div>
      {footer && <div className="group-footer">{footer}</div>}
    </div>
  )
}

export function Row({
  icon,
  iconBg,
  label,
  sub,
  value,
  onClick,
  chevron,
  right,
  className = '',
}: {
  icon?: string
  iconBg?: string
  label: ReactNode
  sub?: ReactNode
  value?: ReactNode
  onClick?: () => void
  chevron?: boolean
  right?: ReactNode
  className?: string
}) {
  const content = (
    <>
      {icon && (
        <span className="row-icon" style={{ background: iconBg || 'var(--label-2)' }}>
          <Icon name={icon} size={18} stroke={2.1} />
        </span>
      )}
      <span className="label">
        {label}
        {sub && <span className="sub">{sub}</span>}
      </span>
      {value != null && <span className="value">{value}</span>}
      {right}
      {(chevron ?? !!onClick) && <Icon name="chev-r" size={16} stroke={2.4} className="chev" />}
    </>
  )
  const cls = `list-row ${icon ? 'has-icon' : ''} ${className}`
  return onClick ? (
    <button className={cls} onClick={onClick}>
      {content}
    </button>
  ) : (
    <div className={cls}>{content}</div>
  )
}

export function ToggleRow(props: { icon?: string; iconBg?: string; label: ReactNode; sub?: ReactNode; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <Row
      icon={props.icon}
      iconBg={props.iconBg}
      label={props.label}
      sub={props.sub}
      chevron={false}
      right={<Switch on={props.on} onChange={props.onChange} disabled={props.disabled} />}
    />
  )
}

/* ---------------- Toast + dialogs + sheets (one provider) ---------------- */
interface SheetOpts {
  bare?: boolean
  full?: boolean
  elev?: boolean
  onClose?: () => void
}
interface SheetDef {
  id: number
  render: (close: () => void) => ReactNode
  opts: SheetOpts
}
interface ConfirmOpts {
  title: string
  message?: string
  confirm: string
  destructive?: boolean
  cancel?: string
}
interface UICtx {
  openSheet: (render: (close: () => void) => ReactNode, opts?: SheetOpts) => () => void
  toast: (msg: string, icon?: string) => void
  confirm: (o: ConfirmOpts) => Promise<boolean>
}
const Ctx = createContext<UICtx>(null as any)
export const useUI = () => useContext(Ctx)

let sheetSeq = 1

export function UIProvider({ children }: { children: ReactNode }) {
  const [sheets, setSheets] = useState<SheetDef[]>([])
  const [toastMsg, setToast] = useState<{ id: number; msg: string; icon?: string } | null>(null)
  const [dialog, setDialog] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null)

  const close = useCallback((id: number) => {
    setSheets((s) => {
      const d = s.find((x) => x.id === id)
      d?.opts.onClose?.()
      return s.filter((x) => x.id !== id)
    })
  }, [])

  const openSheet = useCallback(
    (render: SheetDef['render'], opts: SheetOpts = {}) => {
      const id = sheetSeq++
      setSheets((s) => [...s, { id, render, opts }])
      return () => close(id)
    },
    [close],
  )

  const toast = useCallback((msg: string, icon?: string) => {
    const id = Date.now()
    setToast({ id, msg, icon })
    setTimeout(() => setToast((t) => (t?.id === id ? null : t)), 2600)
  }, [])

  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setDialog({ ...o, resolve })), [])

  // keyboard offset so sheets ride above the iOS keyboard
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const on = () => {
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
      document.documentElement.style.setProperty('--kb', `${kb > 80 ? kb : 0}px`)
      if (kb > 80) window.scrollTo(0, 0)
    }
    vv.addEventListener('resize', on)
    vv.addEventListener('scroll', on)
    return () => {
      vv.removeEventListener('resize', on)
      vv.removeEventListener('scroll', on)
    }
  }, [])

  return (
    <Ctx.Provider value={{ openSheet, toast, confirm }}>
      {children}
      <AnimatePresence>
        {sheets.map((s) => (
          <SheetFrame key={s.id} def={s} onClose={() => close(s.id)} />
        ))}
      </AnimatePresence>
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            key={toastMsg.id}
            className="toast"
            initial={{ y: -30, opacity: 0, x: '-50%', scale: 0.9 }}
            animate={{ y: 0, opacity: 1, x: '-50%', scale: 1 }}
            exit={{ y: -20, opacity: 0, x: '-50%', scale: 0.95 }}
            transition={spring}
          >
            {toastMsg.icon && <Icon name={toastMsg.icon} size={18} stroke={2.4} />}
            {toastMsg.msg}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {dialog && (
          <ConfirmDialog
            key="dlg"
            o={dialog}
            done={(v) => {
              dialog.resolve(v)
              setDialog(null)
            }}
          />
        )}
      </AnimatePresence>
    </Ctx.Provider>
  )
}

function ConfirmDialog({ o, done }: { o: ConfirmOpts; done: (v: boolean) => void }) {
  return (
    <>
      <motion.div className="scrim" style={{ zIndex: 90 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => done(false)} />
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={spring}
        style={{ position: 'fixed', left: 10, right: 10, bottom: 'calc(var(--safe-bottom) + 10px)', zIndex: 91, display: 'flex', flexDirection: 'column', gap: 8 }}
      >
        <div style={{ background: 'var(--bg-elev)', borderRadius: 22, overflow: 'hidden' }}>
          <div style={{ padding: '16px 20px 14px', textAlign: 'center' }}>
            <div className="footnote" style={{ fontWeight: 600, color: 'var(--label-2)' }}>
              {o.title}
            </div>
            {o.message && (
              <div className="footnote secondary" style={{ marginTop: 4 }}>
                {o.message}
              </div>
            )}
          </div>
          <button
            onClick={() => done(true)}
            style={{ width: '100%', height: 56, borderTop: '0.5px solid var(--sep)', fontSize: 19, color: o.destructive ? 'var(--bad)' : 'var(--accent)' }}
          >
            {o.confirm}
          </button>
        </div>
        <button onClick={() => done(false)} style={{ height: 56, borderRadius: 22, background: 'var(--bg-elev)', fontSize: 19, fontWeight: 600, color: 'var(--accent)' }}>
          {o.cancel || 'Cancel'}
        </button>
      </motion.div>
    </>
  )
}

const DragCtx = createContext<{ controls: DragControls; close: () => void } | null>(null)

function SheetFrame({ def, onClose }: { def: SheetDef; onClose: () => void }) {
  const controls = useDragControls()
  if (def.opts.bare)
    return (
      <motion.div
        style={{ position: 'fixed', inset: 0, zIndex: 60 }}
        initial={{ opacity: 0, scale: 1.04 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 1.03 }}
        transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
      >
        {def.render(onClose)}
      </motion.div>
    )
  return (
    <DragCtx.Provider value={{ controls, close: onClose }}>
      <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} onClick={onClose} />
      <motion.div
        className={`sheet ${def.opts.full ? 'full' : ''} ${def.opts.elev ? 'elev' : ''}`}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={spring}
        drag="y"
        dragControls={controls}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.03, bottom: 0.9 }}
        onDragEnd={(_, info) => {
          if (info.offset.y > 110 || info.velocity.y > 650) onClose()
        }}
      >
        <div className="sheet-grab" onPointerDown={(e) => controls.start(e)}>
          <span />
        </div>
        {def.render(onClose)}
      </motion.div>
    </DragCtx.Provider>
  )
}

export function SheetHeader({ title, left, right }: { title?: ReactNode; left?: ReactNode; right?: ReactNode }) {
  const ctx = useContext(DragCtx)
  return (
    <div className="sheet-head" onPointerDown={(e) => ctx?.controls.start(e)}>
      <div className="side" onPointerDown={(e) => e.stopPropagation()}>
        {left}
      </div>
      <div className="t">{title}</div>
      <div className="side r" onPointerDown={(e) => e.stopPropagation()}>
        {right === undefined ? (
          <button className="icon-btn" aria-label="Close" onClick={() => ctx?.close()}>
            <Icon name="x" size={16} stroke={2.6} />
          </button>
        ) : (
          right
        )}
      </div>
    </div>
  )
}

/* ---------------- Navigation stack (Settings) ---------------- */
interface NavPage {
  id: number
  el: ReactNode
}
const NavCtx = createContext<{ push: (el: ReactNode) => void; pop: () => void; depth: number }>({ push: () => {}, pop: () => {}, depth: 0 })
export const useNav = () => useContext(NavCtx)

export function NavStack({ root }: { root: ReactNode }) {
  const [stack, setStack] = useState<NavPage[]>([])
  const push = useCallback((el: ReactNode) => setStack((s) => [...s, { id: sheetSeq++, el }]), [])
  const pop = useCallback(() => setStack((s) => s.slice(0, -1)), [])
  return (
    <NavCtx.Provider value={{ push, pop, depth: stack.length }}>
      <motion.div style={{ position: 'absolute', inset: 0 }} animate={{ x: stack.length ? '-28%' : 0, opacity: stack.length ? 0.6 : 1 }} transition={spring}>
        {root}
      </motion.div>
      <AnimatePresence initial={false}>
        {stack.map((p, i) => (
          <StackPage key={p.id} onBack={pop} covered={i < stack.length - 1}>
            {p.el}
          </StackPage>
        ))}
      </AnimatePresence>
    </NavCtx.Provider>
  )
}

function StackPage({ children, onBack, covered }: { children: ReactNode; onBack: () => void; covered: boolean }) {
  const controls = useDragControls()
  return (
    <motion.div
      className="page"
      initial={{ x: '100%' }}
      animate={{ x: covered ? '-28%' : 0 }}
      exit={{ x: '100%' }}
      transition={spring}
      drag="x"
      dragControls={controls}
      dragListener={false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={{ left: 0, right: 1 }}
      onDragEnd={(_, info) => {
        if (info.offset.x > 90 || info.velocity.x > 500) onBack()
      }}
      style={{ boxShadow: '-10px 0 30px rgba(0,0,0,0.08)' }}
    >
      {children}
      <div className="page-edge" onPointerDown={(e) => controls.start(e)} />
    </motion.div>
  )
}

export function Page({ title, back = 'Back', children, right }: { title: string; back?: string; children: ReactNode; right?: ReactNode }) {
  const nav = useNav()
  return (
    <div className="screen" style={{ paddingBottom: 'calc(var(--safe-bottom) + 120px)' }}>
      <div className="nav-bar">
        <button className="back" onClick={nav.pop}>
          <Icon name="chev-l" size={22} stroke={2.6} />
          {back}
        </button>
        <span className="nt">{title}</span>
        <div>{right}</div>
      </div>
      {children}
    </div>
  )
}

/* ---------------- Wheel picker ---------------- */
const ITEM_H = 40

export function Wheel<T extends string | number>({
  values,
  value,
  onChange,
  format = (v: T) => String(v),
  width = 90,
  align = 'center',
}: {
  values: T[]
  value: T
  onChange: (v: T) => void
  format?: (v: T) => string
  width?: number
  align?: 'center' | 'left' | 'right'
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const idx = Math.max(0, values.indexOf(value))
  const last = useRef(idx)
  const timer = useRef<any>(0)
  const programmatic = useRef(false)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const target = idx * ITEM_H
    if (Math.abs(el.scrollTop - target) > 2) {
      programmatic.current = true
      el.scrollTop = target
      setScrollTop(target)
      setTimeout(() => (programmatic.current = false), 50)
    }
    last.current = idx
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, values.length])

  const onScroll = () => {
    const el = ref.current!
    setScrollTop(el.scrollTop)
    const i = Math.max(0, Math.min(values.length - 1, Math.round(el.scrollTop / ITEM_H)))
    if (i !== last.current) {
      last.current = i
      if (!programmatic.current) haptic()
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (values[i] !== value) onChange(values[i])
    }, 90)
  }

  return (
    <div ref={ref} className="wheel" style={{ width }} onScroll={onScroll}>
      <div className="wheel-pad" />
      {values.map((v, i) => {
        const dist = Math.abs(i * ITEM_H - scrollTop) / ITEM_H
        if (dist > 4) return <div key={String(v)} className="wheel-item" />
        const sel = dist < 0.5
        return (
          <div
            key={String(v)}
            className="wheel-item"
            style={{
              justifyContent: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center',
              opacity: Math.max(0.25, 1 - dist * 0.28),
              transform: `scale(${1 - Math.min(dist, 3) * 0.06})`,
              fontWeight: sel ? 600 : 400,
            }}
            onClick={() => ref.current?.scrollTo({ top: i * ITEM_H, behavior: 'smooth' })}
          >
            {format(v)}
          </div>
        )
      })}
      <div className="wheel-pad" />
    </div>
  )
}

export function WheelGroup({ children }: { children: ReactNode }) {
  return (
    <div className="wheel-wrap">
      <div className="wheel-band" />
      {children}
    </div>
  )
}

export const range = (a: number, b: number, step = 1) => {
  const out: number[] = []
  for (let v = a; v <= b + 1e-9; v += step) out.push(Math.round(v * 100) / 100)
  return out
}

/* ---------------- Photo from Blob ---------------- */
export function useObjectURL(blob?: Blob | null): string | undefined {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) return setUrl(undefined)
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url
}

export function Photo({ blob, style, className }: { blob?: Blob; style?: CSSProperties; className?: string }) {
  const url = useObjectURL(blob)
  if (!url) return null
  return <img src={url} alt="" className={className} style={{ width: '100%', height: '100%', objectFit: 'cover', ...style }} draggable={false} />
}
