import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useLiveQuery } from 'dexie-react-hooks'
import { kvGet, type Profile } from './db'
import { Icon, Logo } from './ui/Icon'
import { NavStack, UIProvider, useNav, useUI } from './ui/kit'
import { deepMerge, DEFAULT_SETTINGS, type Settings } from './lib/settings'
import { iso } from './lib/date'
import { resumePending } from './lib/ai'
import { haptic } from './lib/haptics'
import { Onboarding } from './screens/Onboarding'
import { LockScreen } from './screens/Lock'
import { AddMenu, Home, useAddActions } from './screens/Home'
import { Progress } from './screens/Progress'
import { RecognitionPage, SettingsRoot } from './screens/Settings'
import { SheetHeader } from './ui/kit'

type Tab = 'home' | 'progress' | 'settings'

function useTheme(s: Settings) {
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = s.theme === 'dark' || (s.theme === 'system' && mq.matches)
      const root = document.documentElement
      root.dataset.theme = dark ? 'dark' : 'light'
      if (s.accent === 'ink') delete root.dataset.accent
      else root.dataset.accent = s.accent
      document.getElementById('meta-theme')?.setAttribute('content', dark ? '#000000' : '#F4F4F6')
      try {
        localStorage.setItem('plate-theme', s.theme)
        localStorage.setItem('plate-accent', s.accent === 'ink' ? '' : s.accent)
      } catch {}
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [s.theme, s.accent])
}

export default function App() {
  return (
    <UIProvider>
      <Root />
    </UIProvider>
  )
}

const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
const standalone = (navigator as any).standalone === true || matchMedia('(display-mode: standalone)').matches

function Root() {
  const loaded = useLiveQuery(async () => ({ s: await kvGet('settings'), p: (await kvGet<Profile>('profile')) ?? null }), [])
  const s = deepMerge(DEFAULT_SETTINGS, loaded?.s || {})
  useTheme(s)
  const [locked, setLocked] = useState<boolean | null>(null)
  const [onboarding, setOnboarding] = useState<boolean | null>(null)
  const [skipInstall, setSkipInstall] = useState(() => sessionStorage.getItem('plate-skip-install') === '1')
  const hiddenAt = useRef<number | null>(null)

  useEffect(() => {
    if (loaded && locked === null) setLocked(!!(s.lock.enabled && s.lock.pinHash))
    if (loaded && onboarding === null) setOnboarding(!loaded.p)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded])

  useEffect(() => {
    const on = () => {
      if (document.visibilityState === 'hidden') hiddenAt.current = Date.now()
      else if (hiddenAt.current && s.lock.enabled && s.lock.pinHash) {
        if (Date.now() - hiddenAt.current >= s.lock.autoLockMin * 60_000) setLocked(true)
        hiddenAt.current = null
      }
    }
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [s.lock.enabled, s.lock.pinHash, s.lock.autoLockMin])

  useEffect(() => {
    navigator.storage?.persist?.().catch(() => {})
    resumePending()
  }, [])

  if (!loaded || locked === null || onboarding === null) return <div className="app" />

  if (onboarding || !loaded.p) {
    if (isIOS && !standalone && !skipInstall)
      return (
        <InstallScreen
          onSkip={() => {
            sessionStorage.setItem('plate-skip-install', '1')
            setSkipInstall(true)
          }}
        />
      )
    return (
      <Onboarding
        onFinish={() => {
          setLocked(false)
          setOnboarding(false)
        }}
      />
    )
  }
  if (locked) return <LockScreen settings={s} name={loaded.p.name} onUnlock={() => setLocked(false)} />
  return <Main />
}

function Main() {
  const ui = useUI()
  const [tab, setTab] = useState<Tab>('home')
  const [date, setDate] = useState(iso())
  const [deepLink, setDeepLink] = useState<string | null>(null)
  const goToRecognition = () => {
    setTab('settings')
    setDeepLink('recognition')
  }
  const actions = useAddActions(date, goToRecognition)

  // Roll over to the new day if the app stays open past midnight
  useEffect(() => {
    const t = setInterval(() => {
      const now = iso()
      setDate((d) => (d < now && d === lastToday.current ? now : d))
      lastToday.current = now
    }, 60_000)
    return () => clearInterval(t)
  }, [])
  const lastToday = useRef(iso())

  const openAdd = () => {
    haptic()
    ui.openSheet((c) => (
      <>
        <SheetHeader title="Add" />
        <AddMenu close={c} actions={actions} />
      </>
    ))
  }

  const tabs: { id: Tab; icon: string; label: string }[] = [
    { id: 'home', icon: 'home', label: 'Home' },
    { id: 'progress', icon: 'chart', label: 'Progress' },
    { id: 'settings', icon: 'gear', label: 'Settings' },
  ]

  return (
    <div className="app">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} style={{ position: 'absolute', inset: 0 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }}>
          {tab === 'home' && <Home date={date} setDate={setDate} goToRecognition={goToRecognition} />}
          {tab === 'progress' && <Progress />}
          {tab === 'settings' && (
            <NavStack
              root={
                <>
                  <SettingsRoot />
                  <DeepLink link={deepLink} clear={() => setDeepLink(null)} />
                </>
              }
            />
          )}
        </motion.div>
      </AnimatePresence>

      <div className="tabbar-wrap">
        <nav className="tabbar">
          {tabs.map((t) => (
            <button
              key={t.id}
              className={`tab ${tab === t.id ? 'on' : ''}`}
              onClick={() => {
                if (tab !== t.id) haptic()
                setTab(t.id)
                if (t.id === 'home' && tab === 'home') setDate(iso())
              }}
            >
              {tab === t.id && <motion.span layoutId="tab-bg" className="tab-bg" transition={{ type: 'spring', damping: 30, stiffness: 400 }} />}
              <Icon name={t.icon} size={23} stroke={tab === t.id ? 2.3 : 1.9} />
              {t.label}
            </button>
          ))}
        </nav>
        <button className="fab" onClick={openAdd} aria-label="Add">
          <Icon name="plus" size={28} stroke={2.6} />
        </button>
      </div>
    </div>
  )
}

function DeepLink({ link, clear }: { link: string | null; clear: () => void }) {
  const nav = useNav()
  useEffect(() => {
    if (link === 'recognition') {
      nav.push(<RecognitionPage />)
      clear()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link])
  return null
}

function InstallScreen({ onSkip }: { onSkip: () => void }) {
  return (
    <div className="app" style={{ display: 'flex', flexDirection: 'column', padding: 'calc(var(--safe-top) + 60px) 24px calc(var(--safe-bottom) + 24px)' }}>
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center', gap: 12 }}>
        <Logo size={72} />
        <div className="title-1" style={{ marginTop: 10 }}>Add Plate to your Home Screen</div>
        <div className="subhead secondary" style={{ maxWidth: 320, lineHeight: 1.4 }}>
          It runs full screen like a regular app, works offline, and keeps your data in one place.
        </div>
      </div>
      <div className="card stack" style={{ marginTop: 32, gap: 18 }}>
        {[
          ['share', <>Tap the <b>Share</b> button in Safari’s toolbar</>],
          ['plus', <>Choose <b>Add to Home Screen</b></>],
          ['check', <>Open <b>Plate</b> from your Home Screen</>],
        ].map(([icon, text], i) => (
          <div key={i} className="row gap-12">
            <span className="row-icon" style={{ background: 'var(--fill)', color: 'var(--accent)', width: 38, height: 38, borderRadius: 11 }}>
              <Icon name={icon as string} size={20} stroke={2.2} />
            </span>
            <span className="subhead">{text}</span>
          </div>
        ))}
      </div>
      <div style={{ flex: 1 }} />
      <div className="footnote secondary center" style={{ marginBottom: 14, lineHeight: 1.4 }}>
        Safari and the Home Screen app keep separate data, so set up from the Home Screen icon.
      </div>
      <button className="btn secondary block" onClick={onSkip}>
        Continue in Safari
      </button>
    </div>
  )
}
