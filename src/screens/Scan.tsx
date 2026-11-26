import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Icon } from '../ui/Icon'
import { spring, useObjectURL, useUI } from '../ui/kit'
import { toJpeg, videoFrame } from '../lib/image'
import { haptic } from '../lib/haptics'
import { hasRecognition } from '../lib/ai'
import { useSettings } from '../lib/settings'
import { ContextForm, logAndAnalyze, type Context } from './Food'

type Mode = 'food' | 'label'

export function ScanScreen({ date, close, onNeedSetup }: { date: string; close: () => void; onNeedSetup: () => void }) {
  const ui = useUI()
  const s = useSettings()
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [camState, setCamState] = useState<'starting' | 'live' | 'unavailable'>('starting')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [mode, setMode] = useState<Mode>('food')
  const [ctx, setCtx] = useState<Context>({ origin: 'homemade', restaurant: '', note: '' })
  const [flash, setFlash] = useState(false)
  const url = useObjectURL(photo)

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return setCamState('unavailable')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        audio: false,
      })
      streamRef.current = stream
      const v = videoRef.current
      if (v) {
        v.srcObject = stream
        await v.play().catch(() => {})
      }
      setCamState('live')
    } catch {
      setCamState('unavailable')
    }
  }

  useEffect(() => {
    start()
    return stop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const shoot = async () => {
    const v = videoRef.current
    if (!v || camState !== 'live' || !v.videoWidth) return fileRef.current?.click()
    haptic()
    setFlash(true)
    setTimeout(() => setFlash(false), 180)
    const b = await videoFrame(v)
    setPhoto(b)
    stop()
    if (mode === 'label') setCtx((c) => ({ ...c, origin: 'packaged' }))
  }

  const pick = async (f?: File) => {
    if (!f) return
    try {
      const b = await toJpeg(f)
      stop()
      setPhoto(b)
    } catch {
      ui.toast('Couldn’t open that photo')
    }
  }

  const retake = () => {
    setPhoto(null)
    start()
  }

  const submit = async () => {
    if (!photo) return
    if (!hasRecognition(s)) {
      close()
      onNeedSetup()
      return
    }
    haptic()
    const small = await toJpeg(photo, 1280, 0.82)
    await logAndAnalyze({
      date,
      photo: small,
      origin: ctx.origin,
      restaurant: ctx.restaurant.trim() || undefined,
      userNote: [mode === 'label' ? 'Read the nutrition facts label in the photo and use those values.' : '', ctx.note.trim()].filter(Boolean).join(' ') || undefined,
      source: 'scan',
    })
    close()
  }

  const corner = (pos: string): React.CSSProperties => {
    const base: React.CSSProperties = { borderWidth: 0 }
    const w = 4
    if (pos.includes('t')) base.top = 0
    if (pos.includes('b')) base.bottom = 0
    if (pos.includes('l')) base.left = 0
    if (pos.includes('r')) base.right = 0
    const r = 26
    if (pos === 'tl') Object.assign(base, { borderTopWidth: w, borderLeftWidth: w, borderTopLeftRadius: r })
    if (pos === 'tr') Object.assign(base, { borderTopWidth: w, borderRightWidth: w, borderTopRightRadius: r })
    if (pos === 'bl') Object.assign(base, { borderBottomWidth: w, borderLeftWidth: w, borderBottomLeftRadius: r })
    if (pos === 'br') Object.assign(base, { borderBottomWidth: w, borderRightWidth: w, borderBottomRightRadius: r })
    return base
  }

  return (
    <div className="camera">
      <video ref={videoRef} playsInline muted autoPlay style={{ opacity: photo ? 0 : 1 }} />
      {url && <img className="still" src={url} alt="" />}
      <AnimatePresence>{flash && <motion.div key="f" initial={{ opacity: 0.9 }} animate={{ opacity: 0 }} exit={{ opacity: 0 }} style={{ position: 'absolute', inset: 0, background: '#fff' }} />}</AnimatePresence>

      {/* Top bar */}
      <div className="row between" style={{ position: 'relative', zIndex: 2, padding: 'calc(var(--safe-top) + 8px) 16px 0' }}>
        <button className="icon-btn glass-dark" onClick={() => { stop(); close() }} aria-label="Close">
          <Icon name="x" size={17} stroke={2.6} />
        </button>
        <div className="glass-dark" style={{ padding: '7px 14px', borderRadius: 999, fontSize: 15, fontWeight: 600 }}>
          {photo ? 'Add details' : mode === 'label' ? 'Nutrition label' : 'Scan food'}
        </div>
        <div style={{ width: 36 }} />
      </div>

      {/* Viewfinder */}
      {!photo && camState !== 'unavailable' && (
        <div style={{ position: 'absolute', left: '50%', top: '44%', width: '74vw', height: mode === 'label' ? '54vh' : '74vw', maxWidth: 360, maxHeight: mode === 'label' ? 520 : 360, transform: 'translate(-50%,-50%)', zIndex: 1, transition: 'height 0.35s cubic-bezier(0.32,0.72,0,1)' }}>
          {['tl', 'tr', 'bl', 'br'].map((p) => (
            <div key={p} className="frame-corner" style={corner(p)} />
          ))}
        </div>
      )}

      {camState === 'unavailable' && !photo && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32, textAlign: 'center', zIndex: 1 }}>
          <Icon name="camera" size={44} stroke={1.6} />
          <div className="title-3">Use your camera</div>
          <div className="subhead" style={{ opacity: 0.7, maxWidth: 280 }}>Take a photo of your meal, or pick one from your library.</div>
        </div>
      )}

      <div style={{ flex: 1 }} />

      {/* Bottom */}
      <AnimatePresence mode="wait" initial={false}>
        {!photo ? (
          <motion.div key="cam" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} style={{ position: 'relative', zIndex: 2, padding: '0 20px calc(var(--safe-bottom) + 18px)' }}>
            <div className="row gap-8" style={{ justifyContent: 'center', marginBottom: 22 }}>
              {(['food', 'label'] as Mode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => { haptic(); setMode(m) }}
                  className="row gap-6"
                  style={{ padding: '9px 16px', borderRadius: 999, fontSize: 14, fontWeight: 600, background: mode === m ? '#fff' : 'rgba(30,30,32,0.55)', color: mode === m ? '#000' : '#fff', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }}
                >
                  <Icon name={m === 'food' ? 'fork' : 'text'} size={16} />
                  {m === 'food' ? 'Food' : 'Label'}
                </button>
              ))}
            </div>
            <div className="row between" style={{ alignItems: 'center' }}>
              <button className="icon-btn glass-dark" style={{ width: 52, height: 52 }} onClick={() => fileRef.current?.click()} aria-label="Choose from library">
                <Icon name="photo" size={24} />
              </button>
              <button className="shutter" onClick={shoot} aria-label="Take photo">
                <span />
              </button>
              <div style={{ width: 52 }} />
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="review"
            initial={{ y: 60, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 60, opacity: 0 }}
            transition={spring}
            className="glass-dark"
            style={{ background: 'rgba(16,16,18,0.84)', position: 'relative', zIndex: 2, margin: '0 10px calc(var(--safe-bottom) + 10px)', marginBottom: 'calc(var(--safe-bottom) + 10px + var(--kb))', borderRadius: 30, padding: 16 }}
          >
            <div className="headline" style={{ margin: '2px 4px 12px' }}>Where’s this from?</div>
            <ContextForm value={ctx} onChange={setCtx} dark />
            <div className="row gap-8" style={{ marginTop: 14 }}>
              <button className="btn medium" style={{ background: 'rgba(255,255,255,0.14)', color: '#fff', flex: 0.8 }} onClick={retake}>
                Retake
              </button>
              <button className="btn medium" style={{ background: '#fff', color: '#000', flex: 1.4 }} onClick={submit}>
                Log meal
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0] || undefined)} />
    </div>
  )
}
