import { useEffect, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Icon, Logo } from '../ui/Icon'
import { SheetHeader, useUI } from '../ui/kit'
import { canPromptInstall, iosBrowser, iosVersion, isAndroid, isIOS, onInstallAvailable, promptInstall } from '../lib/platform'
import { haptic } from '../lib/haptics'

type Step = { icon: ReactNode; text: ReactNode }

/** Safari's share icon (square with an arrow), drawn to match iOS */
const ShareGlyph = () => <Icon name="share" size={20} stroke={2.1} />
const Dots = () => (
  <span style={{ fontWeight: 800, letterSpacing: 1, fontSize: 17, lineHeight: 1 }} aria-hidden>
    •••
  </span>
)

function iosSteps(): { steps: Step[]; note?: string; arrow?: 'bottom-right' | 'bottom-center' | 'top-right' } {
  const browser = iosBrowser()
  if (browser === 'inapp') {
    return {
      steps: [
        { icon: <Dots />, text: <>Tap the <b>•••</b> or compass button in this app’s browser</> },
        { icon: <Icon name="link" size={20} />, text: <>Choose <b>Open in Safari</b> (or copy the link and paste it into Safari)</> },
        { icon: <ShareGlyph />, text: <>In Safari, add Plate to your Home Screen</> },
      ],
      note: 'Apps like Instagram or Messages open links in their own browser, which can’t install web apps.',
    }
  }
  if (browser !== 'safari') {
    return {
      steps: [
        { icon: <ShareGlyph />, text: <>Tap <b>Share</b>. In Chrome it’s in the address bar; in Firefox and Edge it’s under the <b>•••</b> menu</> },
        { icon: <Icon name="plus" size={20} stroke={2.4} />, text: <>Choose <b>Add to Home Screen</b></> },
        { icon: <Icon name="check" size={20} stroke={2.6} />, text: <>Open <b>Plate</b> from your Home Screen</> },
      ],
      arrow: 'top-right',
      note: 'Safari works best for this if the option is missing.',
    }
  }
  if (iosVersion() >= 26) {
    return {
      steps: [
        { icon: <Dots />, text: <>Tap <b>•••</b> at the bottom right of Safari</> },
        { icon: <ShareGlyph />, text: <>Tap <b>Share</b></> },
        { icon: <Icon name="plus" size={20} stroke={2.4} />, text: <>Scroll down and tap <b>Add to Home Screen</b></> },
        { icon: <Icon name="check" size={20} stroke={2.6} />, text: <>Leave <b>Open as Web App</b> on, tap <b>Add</b>, then open Plate from your Home Screen</> },
      ],
      arrow: 'bottom-right',
    }
  }
  return {
    steps: [
      { icon: <ShareGlyph />, text: <>Tap the <b>Share</b> button in Safari’s toolbar</> },
      { icon: <Icon name="plus" size={20} stroke={2.4} />, text: <>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b></> },
      { icon: <Icon name="check" size={20} stroke={2.6} />, text: <>Open <b>Plate</b> from your Home Screen</> },
    ],
    arrow: 'bottom-center',
  }
}

function androidSteps(): Step[] {
  return [
    { icon: <Dots />, text: <>Tap the <b>⋮</b> menu in your browser</> },
    { icon: <Icon name="plus" size={20} stroke={2.4} />, text: <>Tap <b>Install app</b> or <b>Add to Home screen</b></> },
    { icon: <Icon name="check" size={20} stroke={2.6} />, text: <>Open <b>Plate</b> from your Home Screen</> },
  ]
}

function useCanPrompt() {
  const [can, setCan] = useState(canPromptInstall())
  useEffect(() => {
    const off = onInstallAvailable(() => setCan(canPromptInstall()))
    return () => {
      off()
    }
  }, [])
  return can
}

function Steps({ steps }: { steps: Step[] }) {
  return (
    <div className="card stack" style={{ gap: 16 }}>
      {steps.map((s, i) => (
        <motion.div key={i} className="row gap-12" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.07 }}>
          <span className="row-icon" style={{ background: 'var(--fill)', color: 'var(--accent)', width: 38, height: 38, borderRadius: 11 }}>
            {s.icon}
          </span>
          <span className="subhead" style={{ lineHeight: 1.35 }}>{s.text}</span>
        </motion.div>
      ))}
    </div>
  )
}

function InstallBody({ compact }: { compact?: boolean }) {
  const ui = useUI()
  const can = useCanPrompt()
  const ios = isIOS ? iosSteps() : null
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href)
      ui.toast('Link copied', 'check')
    } catch {}
  }
  return (
    <div className="stack" style={{ gap: 14 }}>
      {can ? (
        <button
          className="btn primary block"
          onClick={async () => {
            haptic()
            await promptInstall()
          }}
        >
          <Icon name="download" size={20} />
          Install Plate
        </button>
      ) : (
        <Steps steps={ios ? ios.steps : androidSteps()} />
      )}
      {ios?.note && <div className="footnote secondary center" style={{ padding: '0 8px', lineHeight: 1.4 }}>{ios.note}</div>}
      {ios && iosBrowser() === 'inapp' && (
        <button className="btn secondary block medium" onClick={copy}>
          <Icon name="copy" size={18} />
          Copy link
        </button>
      )}
      {!compact && (
        <div className="footnote secondary center" style={{ padding: '0 8px', lineHeight: 1.4 }}>
          {isAndroid ? 'Installed, Plate runs full screen and works offline.' : 'Your iPhone keeps the Home Screen app’s data separate from Safari, so set Plate up from the icon.'}
        </div>
      )}
    </div>
  )
}

/** Bouncing pointer toward where the Share / ••• button is on iPhone */
function Pointer() {
  const ios = isIOS ? iosSteps() : null
  if (!ios?.arrow) return null
  const pos: React.CSSProperties =
    ios.arrow === 'bottom-right'
      ? { right: 26, bottom: 'calc(var(--safe-bottom) + 6px)' }
      : ios.arrow === 'bottom-center'
        ? { left: '50%', marginLeft: -16, bottom: 'calc(var(--safe-bottom) + 6px)' }
        : { right: 22, top: 'calc(var(--safe-top) + 6px)' }
  const up = ios.arrow === 'top-right'
  return (
    <motion.div
      style={{ position: 'fixed', zIndex: 5, color: 'var(--accent)', ...pos }}
      animate={{ y: up ? [0, -8, 0] : [0, 8, 0] }}
      transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
      aria-hidden
    >
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" style={{ transform: up ? 'rotate(180deg)' : undefined }}>
        <path d="M12 4v15M6 13l6 6 6-6" />
      </svg>
    </motion.div>
  )
}

/** Full-screen guide shown before setup when Plate is opened in a browser tab on a phone */
export function InstallScreen({ onSkip }: { onSkip: () => void }) {
  return (
    <div className="app" style={{ overflowY: 'auto' }}>
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100%', padding: 'calc(var(--safe-top) + 48px) 24px calc(var(--safe-bottom) + 64px)' }}>
        <div className="stack" style={{ alignItems: 'center', textAlign: 'center', gap: 12 }}>
          <motion.div initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
            <Logo size={72} />
          </motion.div>
          <div className="title-1" style={{ marginTop: 10 }}>Add Plate to your Home Screen</div>
          <div className="subhead secondary" style={{ maxWidth: 320, lineHeight: 1.4 }}>
            It opens full screen like a regular app, works offline, and keeps your data in one place.
          </div>
        </div>
        <div style={{ marginTop: 28 }}>
          <InstallBody />
        </div>
        <div style={{ flex: 1, minHeight: 24 }} />
        <button className="link-btn" style={{ color: 'var(--label-2)', fontSize: 15, alignSelf: 'center' }} onClick={onSkip}>
          Continue in the browser instead
        </button>
      </div>
      <Pointer />
    </div>
  )
}

/** Same guide in a sheet, opened from the in-app reminder */
export function InstallSheet({ close }: { close: () => void }) {
  return (
    <>
      <SheetHeader title="Add to Home Screen" />
      <div className="sheet-body">
        <div className="subhead secondary center" style={{ margin: '0 8px 16px', lineHeight: 1.4 }}>
          Plate is running in a browser tab. The Home Screen app has its own separate storage, so export a backup first (Settings → Export
          backup) and restore it there if you want to keep what you’ve logged.
        </div>
        <InstallBody compact />
      </div>
      <div className="sheet-foot">
        <button className="btn secondary block" onClick={close}>
          Got it
        </button>
      </div>
    </>
  )
}

/** Small reminder card at the top of Home while running in a browser tab */
export function InstallBanner() {
  const ui = useUI()
  const [hidden, setHidden] = useState(() => {
    const t = Number(localStorage.getItem('plate-install-dismissed') || 0)
    return Date.now() - t < 3 * 86400000
  })
  if (hidden) return null
  return (
    <motion.div className="card tight row gap-12" style={{ marginBottom: 12 }} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
      <span className="row-icon" style={{ width: 44, height: 44, borderRadius: 13, background: 'var(--accent)', color: 'var(--on-accent)' }}>
        <Icon name="download" size={22} />
      </span>
      <button className="grow" style={{ textAlign: 'left' }} onClick={() => ui.openSheet((c) => <InstallSheet close={c} />)}>
        <div className="headline">Add Plate to your Home Screen</div>
        <div className="footnote secondary">Full screen, offline, one place for your data</div>
      </button>
      <button
        className="icon-btn plain"
        aria-label="Dismiss"
        style={{ color: 'var(--label-3)' }}
        onClick={() => {
          localStorage.setItem('plate-install-dismissed', String(Date.now()))
          setHidden(true)
        }}
      >
        <Icon name="x" size={16} stroke={2.6} />
      </button>
    </motion.div>
  )
}
