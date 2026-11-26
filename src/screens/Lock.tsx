import { useEffect, useRef, useState } from 'react'
import { motion, useAnimation } from 'motion/react'
import { Icon, Logo } from '../ui/Icon'
import { SheetHeader } from '../ui/kit'
import { haptic } from '../lib/haptics'
import { hashPin, newSalt, verifyBiometric } from '../lib/auth'
import type { Settings } from '../lib/settings'

export function Keypad({ onKey, extra }: { onKey: (k: string) => void; extra?: React.ReactNode }) {
  const keys: [string, string][] = [
    ['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'],
  ]
  return (
    <div className="keypad">
      {keys.map(([k, l]) => (
        <button key={k} className="key" onClick={() => { haptic(); onKey(k) }}>
          {k}
          <small>{l}</small>
        </button>
      ))}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{extra}</div>
      <button className="key" onClick={() => { haptic(); onKey('0') }}>0</button>
      <button className="key" style={{ background: 'none', fontSize: 17 }} onClick={() => onKey('del')} aria-label="Delete">
        <Icon name="chev-l" size={26} stroke={2} />
      </button>
    </div>
  )
}

function Dots({ n, len = 4 }: { n: number; len?: number }) {
  return (
    <div className="pin-dots">
      {Array.from({ length: len }, (_, i) => (
        <span key={i} className={i < n ? 'on' : ''} />
      ))}
    </div>
  )
}

export function LockScreen({ settings, name, onUnlock }: { settings: Settings; name?: string; onUnlock: () => void }) {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState(false)
  const shake = useAnimation()
  const tried = useRef(false)

  const tryFace = async () => {
    if (!settings.lock.faceId || !settings.lock.credId) return
    if (await verifyBiometric(settings.lock.credId)) onUnlock()
  }
  useEffect(() => {
    if (!tried.current) {
      tried.current = true
      tryFace()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const key = async (k: string) => {
    if (k === 'del') return setPin((p) => p.slice(0, -1))
    const next = (pin + k).slice(0, 4)
    setPin(next)
    setErr(false)
    if (next.length === 4) {
      const h = await hashPin(next, settings.lock.salt || '')
      if (h === settings.lock.pinHash) onUnlock()
      else {
        setErr(true)
        haptic()
        await shake.start({ x: [0, -14, 12, -8, 6, 0], transition: { duration: 0.42 } })
        setPin('')
      }
    }
  }

  return (
    <div className="app" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 28, padding: '0 24px' }}>
      <div className="stack" style={{ alignItems: 'center', gap: 10 }}>
        <Logo size={52} />
        <div className="title-2" style={{ marginTop: 8 }}>
          {name ? `Welcome back, ${name.split(' ')[0]}` : 'Welcome back'}
        </div>
        <div className="subhead secondary">{err ? 'Wrong passcode. Try again.' : 'Enter your passcode'}</div>
      </div>
      <motion.div animate={shake}>
        <Dots n={pin.length} />
      </motion.div>
      <Keypad
        onKey={key}
        extra={
          settings.lock.faceId ? (
            <button className="key" style={{ background: 'none' }} onClick={tryFace} aria-label="Use Face ID">
              <Icon name="faceid" size={34} stroke={1.7} />
            </button>
          ) : null
        }
      />
    </div>
  )
}

/** Two-step passcode creation, shown in a sheet */
export function PasscodeSetup({ onDone, close }: { onDone: (hash: string, salt: string) => void; close: () => void }) {
  const [first, setFirst] = useState<string | null>(null)
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const shake = useAnimation()

  const key = async (k: string) => {
    if (k === 'del') return setPin((p) => p.slice(0, -1))
    const next = (pin + k).slice(0, 4)
    setPin(next)
    setErr('')
    if (next.length < 4) return
    if (first == null) {
      setTimeout(() => {
        setFirst(next)
        setPin('')
      }, 150)
    } else if (first === next) {
      const salt = newSalt()
      onDone(await hashPin(next, salt), salt)
      close()
    } else {
      setErr('Passcodes didn’t match. Start again.')
      await shake.start({ x: [0, -14, 12, -8, 6, 0], transition: { duration: 0.42 } })
      setFirst(null)
      setPin('')
    }
  }

  return (
    <>
      <SheetHeader title="Passcode" />
      <div className="sheet-body" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 26, paddingTop: 12 }}>
        <div className="center">
          <div className="title-3">{first == null ? 'Choose a 4-digit passcode' : 'Enter it again'}</div>
          <div className="footnote secondary" style={{ marginTop: 6, minHeight: 18, color: err ? 'var(--bad)' : undefined }}>
            {err || 'Stored only as a secure hash on this device.'}
          </div>
        </div>
        <motion.div animate={shake}>
          <Dots n={pin.length} />
        </motion.div>
        <Keypad onKey={key} />
      </div>
    </>
  )
}
