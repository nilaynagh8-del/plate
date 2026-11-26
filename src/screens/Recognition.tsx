import { useState } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { Icon } from '../ui/Icon'
import { spring, useUI } from '../ui/kit'
import { listModels, PROVIDER_ORDER, PROVIDERS } from '../lib/ai'
import { updateSettings, type Provider, type Settings } from '../lib/settings'
import { haptic } from '../lib/haptics'

export function pickDefaultModel(p: Provider, ids: string[]): string | undefined {
  if (!ids.length) return undefined
  const ver = (id: string) => parseFloat((id.match(/(\d+(?:\.\d+)?)/) || [])[1] || '0')
  const firstMatch = (patterns: RegExp[]) => {
    for (const re of patterns) {
      const hit = ids.filter((i) => re.test(i)).sort((a, b) => ver(b) - ver(a))[0]
      if (hit) return hit
    }
    return ids[0]
  }
  switch (p) {
    case 'anthropic':
      for (const pref of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-opus-5', 'claude-sonnet-5']) if (ids.includes(pref)) return pref
      return ids[0]
    case 'gemini': {
      const flash = ids.filter((i) => /flash/.test(i) && !/(lite|exp|preview|8b|thinking|image|tts|audio|live)/.test(i))
      return [...(flash.length ? flash : ids)].sort((a, b) => ver(b) - ver(a))[0]
    }
    case 'groq':
      return firstMatch([/llama-4-maverick/, /llama-4-scout/, /(vision|-vl)/i, /qwen/i, /gemma/i])
    case 'openrouter':
      return firstMatch([/gemma-4-31b/, /nemotron.*vl/i, /gemma/, /qwen.*vl/i, /llama.*vision/i])
    case 'mistral':
      for (const pref of ['mistral-medium-latest', 'mistral-small-latest', 'pixtral-large-latest']) if (ids.includes(pref)) return pref
      return ids[0]
    default: {
      const gpt = ids.filter((i) => /^gpt-\d+(\.\d+)?(o)?$/.test(i))
      return gpt.length ? [...gpt].sort((a, b) => ver(b) - ver(a))[0] : ids[0]
    }
  }
}

/** List of recognition services with inline key entry. Free services first. Used in onboarding and Settings. */
export function RecognitionForm({ s, onSaved }: { s: Settings; onSaved?: () => void }) {
  const anyKey = PROVIDER_ORDER.some((p) => s.ai.keys[p])
  const [open, setOpen] = useState<Provider | null>(anyKey ? null : 'gemini')
  const free = PROVIDER_ORDER.filter((p) => PROVIDERS[p].free)
  const paid = PROVIDER_ORDER.filter((p) => !PROVIDERS[p].free)
  const primary = s.ai.keys[s.ai.provider] ? s.ai.provider : PROVIDER_ORDER.find((p) => s.ai.keys[p])

  const list = (ps: Provider[]) => (
    <div className="group">
      {ps.map((p) => (
        <ProviderRow
          key={p}
          p={p}
          s={s}
          open={open === p}
          primary={primary === p}
          toggle={() => {
            haptic()
            setOpen((o) => (o === p ? null : p))
          }}
          onSaved={onSaved}
        />
      ))}
    </div>
  )

  return (
    <div className="stack" style={{ gap: 0 }}>
      <div className="group-header" style={{ marginTop: 0 }}>Free, no card needed</div>
      {list(free)}
      <div className="group-footer">
        Connect more than one and Plate switches to the next whenever one hits its free daily limit.
      </div>
      <div className="group-header">Paid</div>
      {list(paid)}
      <div className="group-footer">
        Keys are saved only on this device. Free plans may use what you send them (photos, descriptions) to improve their models. Nothing else
        from Plate is shared.
      </div>
    </div>
  )
}

function ProviderRow({
  p,
  s,
  open,
  primary,
  toggle,
  onSaved,
}: {
  p: Provider
  s: Settings
  open: boolean
  primary: boolean
  toggle: () => void
  onSaved?: () => void
}) {
  const ui = useUI()
  const info = PROVIDERS[p]
  const connected = !!s.ai.keys[p]
  const [key, setKey] = useState(s.ai.keys[p] || '')
  const [state, setState] = useState<'idle' | 'checking' | 'error'>('idle')
  const [msg, setMsg] = useState('')

  const connect = async () => {
    const k = key.trim()
    if (!k) return
    setState('checking')
    setMsg('')
    try {
      const ids = await listModels(p, k)
      if (p === 'openrouter' && !ids.length) throw new Error('No free vision models available right now')
      const current = s.ai.models[p]
      const model = ids.includes(current) ? current : pickDefaultModel(p, ids) || current
      const makePrimary = !s.ai.keys[s.ai.provider]
      await updateSettings({ ai: { keys: { [p]: k }, models: { [p]: model }, ...(makePrimary ? { provider: p } : {}) } as any })
      try {
        localStorage.setItem(`plate-models-${p}`, JSON.stringify(ids))
      } catch {}
      setState('idle')
      haptic()
      ui.toast(`${info.name} connected`, 'check')
      onSaved?.()
    } catch (e: any) {
      setState('error')
      const m = String(e?.message || '')
      setMsg(
        /fetch|network/i.test(m)
          ? 'Couldn’t reach the service. Check your connection.'
          : /No free/.test(m)
            ? m
            : 'That key didn’t work. Double-check and paste it again.',
      )
    }
  }

  const remove = async () => {
    if (!(await ui.confirm({ title: `Remove your ${info.name} key from this device?`, confirm: 'Remove key', destructive: true }))) return
    await updateSettings((cur) => {
      const keys = { ...cur.ai.keys, [p]: '' }
      const next = PROVIDER_ORDER.find((x) => x !== p && keys[x])
      return { ai: { keys, ...(cur.ai.provider === p && next ? { provider: next } : {}) } }
    })
    setKey('')
  }

  return (
    <div style={{ position: 'relative' }} className="provider-row">
      <button className="list-row" onClick={toggle} style={{ alignItems: 'center' }}>
        <span className="label">
          <span className="row gap-8">
            {info.name}
            {primary && connected && <span className="chip" style={{ fontSize: 11, padding: '2px 7px', color: 'var(--accent)' }}>Used first</span>}
          </span>
          <span className="sub">{info.detail}</span>
        </span>
        {connected ? (
          <Icon name="check" size={20} stroke={2.8} style={{ color: 'var(--good)' }} />
        ) : (
          <span className="footnote" style={{ color: 'var(--accent)', fontWeight: 600 }}>Set up</span>
        )}
        <motion.span animate={{ rotate: open ? 180 : 0 }} style={{ display: 'flex', color: 'var(--label-3)' }}>
          <Icon name="chev-d" size={16} stroke={2.4} />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={spring}
            style={{ overflow: 'hidden' }}
          >
            <div className="stack" style={{ gap: 10, padding: '2px 16px 16px' }}>
              <div className="footnote secondary" style={{ lineHeight: 1.45 }}>{info.howTo}</div>
              <div style={{ position: 'relative' }}>
                <input
                  className="field"
                  type="password"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder={`Paste key (${info.keyHint})`}
                  value={key}
                  onChange={(e) => {
                    setKey(e.target.value)
                    setState('idle')
                    setMsg('')
                  }}
                  style={{ paddingRight: 48 }}
                />
                <div style={{ position: 'absolute', right: 14, top: 0, bottom: 0, display: 'flex', alignItems: 'center' }}>
                  {state === 'checking' && <div className="spinner" />}
                  {state === 'error' && <Icon name="warn" size={20} style={{ color: 'var(--bad)' }} />}
                </div>
              </div>
              {msg && <div className="footnote" style={{ color: 'var(--bad)' }}>{msg}</div>}
              <div className="row gap-8">
                <a className="btn secondary medium grow" href={info.keyUrl} target="_blank" rel="noreferrer">
                  Get a key
                  <Icon name="link" size={17} />
                </a>
                <button
                  className="btn primary medium grow"
                  disabled={!key.trim() || state === 'checking' || (connected && key.trim() === s.ai.keys[p])}
                  onClick={connect}
                >
                  {connected && key.trim() === s.ai.keys[p] ? 'Connected' : 'Connect'}
                </button>
              </div>
              {connected && (
                <div className="row between">
                  {!primary ? (
                    <button
                      className="link-btn"
                      style={{ fontSize: 15 }}
                      onClick={() => {
                        haptic()
                        updateSettings({ ai: { provider: p } as any })
                      }}
                    >
                      Use this first
                    </button>
                  ) : (
                    <span />
                  )}
                  <button className="link-btn" style={{ fontSize: 15, color: 'var(--bad)' }} onClick={remove}>
                    Remove key
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
