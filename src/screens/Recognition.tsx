import { useState } from 'react'
import { Icon } from '../ui/Icon'
import { Segmented } from '../ui/kit'
import { listModels, PROVIDERS } from '../lib/ai'
import { updateSettings, type Provider, type Settings } from '../lib/settings'

export function pickDefaultModel(p: Provider, ids: string[]): string | undefined {
  if (!ids.length) return undefined
  if (p === 'anthropic') {
    for (const pref of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-opus-5', 'claude-sonnet-5']) if (ids.includes(pref)) return pref
    return ids[0]
  }
  const ver = (id: string) => parseFloat((id.match(/(\d+(?:\.\d+)?)/) || [])[1] || '0')
  if (p === 'gemini') {
    const flash = ids.filter((i) => /flash/.test(i) && !/(lite|exp|preview|8b|thinking)/.test(i))
    const pool = flash.length ? flash : ids
    return [...pool].sort((a, b) => ver(b) - ver(a))[0]
  }
  const gpt = ids.filter((i) => /^gpt-\d+(\.\d+)?(o)?$/.test(i))
  return gpt.length ? [...gpt].sort((a, b) => ver(b) - ver(a))[0] : ids[0]
}

/** Provider + key entry with live validation. Used in onboarding and Settings. */
export function RecognitionForm({ s, onSaved }: { s: Settings; onSaved?: () => void }) {
  const [provider, setProvider] = useState<Provider>(s.ai.provider)
  const [key, setKey] = useState(s.ai.keys[s.ai.provider] || '')
  const [state, setState] = useState<'idle' | 'checking' | 'ok' | 'error'>(s.ai.keys[s.ai.provider] ? 'ok' : 'idle')
  const [msg, setMsg] = useState('')

  const switchProvider = (p: Provider) => {
    setProvider(p)
    setKey(s.ai.keys[p] || '')
    setState(s.ai.keys[p] ? 'ok' : 'idle')
    setMsg('')
    if (s.ai.keys[p]) updateSettings({ ai: { provider: p } as any })
  }

  const verify = async () => {
    const k = key.trim()
    if (!k) return
    setState('checking')
    setMsg('')
    try {
      const ids = await listModels(provider, k)
      const current = s.ai.models[provider]
      const model = ids.includes(current) ? current : pickDefaultModel(provider, ids) || current
      await updateSettings({ ai: { provider, keys: { [provider]: k }, models: { [provider]: model } } as any })
      try {
        localStorage.setItem(`plate-models-${provider}`, JSON.stringify(ids))
      } catch {}
      setState('ok')
      setMsg(`Connected · ${model}`)
      onSaved?.()
    } catch (e: any) {
      setState('error')
      setMsg(/fetch/i.test(String(e?.message)) ? 'Couldn’t reach the service. Check your connection.' : 'That key didn’t work. Double-check and paste it again.')
    }
  }

  const info = PROVIDERS[provider]
  return (
    <div className="stack" style={{ gap: 14 }}>
      <Segmented
        large
        value={provider}
        onChange={switchProvider}
        options={(Object.keys(PROVIDERS) as Provider[]).map((p) => ({ value: p, label: PROVIDERS[p].name }))}
      />
      <div className="footnote secondary" style={{ padding: '0 4px', lineHeight: 1.4 }}>
        {info.detail}
      </div>
      <div style={{ position: 'relative' }}>
        <input
          className="field"
          type="password"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={`API key (${info.keyHint})`}
          value={key}
          onChange={(e) => {
            setKey(e.target.value)
            setState('idle')
          }}
          style={{ paddingRight: 48 }}
        />
        <div style={{ position: 'absolute', right: 14, top: 0, bottom: 0, display: 'flex', alignItems: 'center' }}>
          {state === 'checking' && <div className="spinner" />}
          {state === 'ok' && <Icon name="check" size={20} stroke={2.8} style={{ color: 'var(--good)' }} />}
          {state === 'error' && <Icon name="warn" size={20} style={{ color: 'var(--bad)' }} />}
        </div>
      </div>
      {msg && (
        <div className="footnote" style={{ color: state === 'error' ? 'var(--bad)' : 'var(--label-2)', padding: '0 4px' }}>
          {msg}
        </div>
      )}
      <div className="row gap-8">
        <a className="btn secondary medium grow" href={info.keyUrl} target="_blank" rel="noreferrer">
          Get a key
          <Icon name="link" size={17} />
        </a>
        <button className="btn primary medium grow" disabled={!key.trim() || state === 'checking' || state === 'ok'} onClick={verify}>
          {state === 'ok' ? 'Connected' : 'Connect'}
        </button>
      </div>
      <div className="footnote tertiary" style={{ padding: '0 4px', lineHeight: 1.4 }}>
        Your key is saved only on this device. Photos are sent straight to {info.name} for analysis and are not stored there by Plate.
      </div>
    </div>
  )
}
