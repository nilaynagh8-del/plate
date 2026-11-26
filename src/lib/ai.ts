import Anthropic from '@anthropic-ai/sdk'
import { db, kvGet, type Entry, type FoodItem, type Origin, type Profile, type Source } from '../db'
import { ageFrom } from './date'
import { getSettings, type Provider, type Settings } from './settings'
import { blobToBase64 } from './image'

export interface FoodAnalysis {
  name: string
  servingLabel?: string
  calories: number
  protein: number
  carbs: number
  fat: number
  fiber?: number
  sugar?: number
  sodium?: number
  healthScore?: number
  confidence?: 'high' | 'medium' | 'low'
  items?: FoodItem[]
  notes?: string
  sources?: Source[]
}

export interface ProviderInfo {
  name: string
  free: boolean
  keyHint: string
  keyUrl: string
  detail: string
  howTo: string
  web: boolean
}

export const PROVIDERS: Record<Provider, ProviderInfo> = {
  gemini: {
    name: 'Gemini',
    free: true,
    keyHint: 'AIza…',
    keyUrl: 'https://aistudio.google.com/apikey',
    detail: 'Google. Best free option for photos, and looks up restaurant nutrition with Google Search.',
    howTo: 'Sign in with your Google account, tap Create API key, copy it. No card needed.',
    web: true,
  },
  groq: {
    name: 'Groq',
    free: true,
    keyHint: 'gsk_…',
    keyUrl: 'https://console.groq.com/keys',
    detail: 'Very fast open models with a free daily allowance.',
    howTo: 'Sign up (Google sign-in works), open API Keys, create one. No card needed.',
    web: false,
  },
  openrouter: {
    name: 'OpenRouter',
    free: true,
    keyHint: 'sk-or-…',
    keyUrl: 'https://openrouter.ai/settings/keys',
    detail: 'Free open models like Gemma and Nemotron. A good backup.',
    howTo: 'Sign up, open Keys, create a key. Plate only uses models marked free.',
    web: false,
  },
  mistral: {
    name: 'Mistral',
    free: true,
    keyHint: 'API key',
    keyUrl: 'https://console.mistral.ai/api-keys',
    detail: 'Free Experiment plan with vision models.',
    howTo: 'Sign up, pick the free Experiment plan (needs a phone number), then create a key.',
    web: false,
  },
  anthropic: {
    name: 'Claude',
    free: false,
    keyHint: 'sk-ant-…',
    keyUrl: 'https://platform.claude.com/settings/keys',
    detail: 'Most accurate portions, with web lookup. Pay per use.',
    howTo: 'Create a key in the Claude Console and add credit.',
    web: true,
  },
  openai: {
    name: 'OpenAI',
    free: false,
    keyHint: 'sk-…',
    keyUrl: 'https://platform.openai.com/api-keys',
    detail: 'Photo and text estimates. Pay per use.',
    howTo: 'Create a key on the OpenAI platform and add credit.',
    web: false,
  },
}

export const PROVIDER_ORDER: Provider[] = ['gemini', 'groq', 'openrouter', 'mistral', 'anthropic', 'openai']

export function hasRecognition(s: Settings): boolean {
  return PROVIDER_ORDER.some((p) => !!s.ai.keys[p])
}

/** Services to try, in order: the primary one first, then (if allowed) every other connected one */
export function providerChain(s: Settings): Provider[] {
  const connected = PROVIDER_ORDER.filter((p) => !!s.ai.keys[p])
  const primary = s.ai.keys[s.ai.provider] ? s.ai.provider : connected[0]
  if (!primary) return []
  if (!s.ai.fallback) return [primary]
  return [primary, ...connected.filter((p) => p !== primary)]
}

class ProviderError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** Errors worth retrying on another model or service: limits, outages, unsupported input, unreadable output */
function shouldFallBack(e: any): boolean {
  const st = e?.status
  const m = String(e?.message || '')
  if (st === 429 || st === 404 || st === 408 || (st >= 500 && st < 600)) return true
  if (/quota|rate|limit|exhausted|overloaded|unavailable|capacity|not found|does not support|image|vision|read the result/i.test(m)) return true
  if (e instanceof SyntaxError || /fetch|network/i.test(m)) return true
  return false
}

const SYSTEM = `You estimate nutrition for meals inside a personal calorie-tracking app. Accuracy matters more than speed: the person is using this to lose weight.

How to estimate:
- Judge the real portion from visual cues: plate or bowl size, utensils, hands, packaging, depth of food. Do not default to a "standard serving" if the photo shows more or less.
- Include hidden calories: cooking oil, butter, dressings, sauces, cheese, sugar in drinks.
- Restaurant food: if a restaurant is named, use that restaurant's published nutrition for the closest menu item when you know it or can find it. Restaurant portions and oil are usually larger than homemade.
- Homemade food: assume typical home cooking for the dish.
- Packaged food: read any visible nutrition label, brand or product and use its values for the amount shown.
- Values are for everything shown or described (the whole amount the person is eating).
- If the image clearly is not food, return name "Not food", all numbers 0 and confidence "low".
- healthScore is 1–10 for nutritional quality (protein, fiber, whole foods, processing, added sugar, saturated fat).

Reply with ONLY one JSON object, no markdown, no other text:
{"name": string (short dish name, Title Case, max 40 chars), "servingLabel": string (e.g. "1 bowl, about 450 g"), "calories": number, "protein": number (g), "carbs": number (g), "fat": number (g), "fiber": number (g), "sugar": number (g), "sodium": number (mg), "healthScore": number, "confidence": "high" | "medium" | "low", "items": [{"name": string, "amount": string, "calories": number, "protein": number, "carbs": number, "fat": number}], "notes": string (one short sentence on the key assumption or where the numbers came from)}`

interface Input {
  image?: string // base64 jpeg
  text: string
  web: boolean
}
interface Output {
  text: string
  sources: Source[]
}

const EFFORT = { fast: 'low', balanced: 'medium', thorough: 'high' } as const

async function callAnthropic(s: Settings, system: string, input: Input): Promise<Output> {
  const key = s.ai.keys.anthropic!
  const model = s.ai.models.anthropic || 'claude-opus-5-5'
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 1 })
  const modern = /(fable|mythos|opus-5|sonnet-5|haiku-5|opus-4-[678]|sonnet-4-6)/.test(model)
  const dynamicSearch = /(fable|mythos|opus-5|sonnet-5|opus-4-[678]|sonnet-4-6)/.test(model)
  const fallback = /(fable-5-[12]|opus-5-5|opus-5$|sonnet-5-5)/.test(model)

  const content: any[] = []
  if (input.image) content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: input.image } })
  content.push({ type: 'text', text: input.text })
  const first = { role: 'user' as const, content }

  const run = async (web: boolean): Promise<Output> => {
    const params: any = { model, max_tokens: 16000, system }
    if (modern) params.output_config = { effort: EFFORT[s.ai.depth] }
    if (web) params.tools = [{ type: dynamicSearch ? 'web_search_20260209' : 'web_search_20250305', name: 'web_search', max_uses: 3 }]
    let messages: any[] = [first]
    const sources: Source[] = []
    for (let turn = 0; turn < 5; turn++) {
      const res: any = fallback
        ? await client.beta.messages.create({ ...params, messages, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as any)
        : await client.messages.create({ ...params, messages })
      for (const b of res.content) {
        if (b.type === 'text' && Array.isArray(b.citations)) {
          for (const c of b.citations) if (c.url) sources.push({ title: c.title || c.url, url: c.url })
        }
      }
      if (res.stop_reason === 'pause_turn') {
        messages = [first, { role: 'assistant', content: res.content }]
        continue
      }
      if (res.stop_reason === 'refusal') throw new Error('The request was declined. Try describing the food instead.')
      const text = res.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('')
      return { text, sources }
    }
    throw new Error('Took too long to look this up.')
  }

  try {
    return await run(input.web)
  } catch (e: any) {
    // Web search can be disabled for an organization; fall back to model knowledge.
    if (input.web && /web_search|tool/i.test(String(e?.message))) return run(false)
    throw e
  }
}

function cachedModels(p: Provider): string[] {
  try {
    return JSON.parse(localStorage.getItem(`plate-models-${p}`) || '[]')
  } catch {
    return []
  }
}

async function callGemini(s: Settings, system: string, input: Input): Promise<Output> {
  const chosen = (s.ai.models.gemini || 'gemini-2.5-flash').replace(/^models\//, '')
  // When the main Flash model hits its small free daily limit, Flash-Lite usually still has room
  const ver = (id: string) => parseFloat((id.match(/(\d+(?:\.\d+)?)/) || [])[1] || '0')
  const lite = cachedModels('gemini')
    .filter((m) => /flash-lite/.test(m) && !/(preview|exp|tts|image|audio)/.test(m) && m !== chosen)
    .sort((a, b) => ver(b) - ver(a))
    .slice(0, 2)
  const candidates = [chosen, ...(lite.length ? lite : ['gemini-2.5-flash-lite'].filter((m) => m !== chosen))]
  let last: any
  for (const model of candidates) {
    try {
      return await geminiOnce(s, model, system, input)
    } catch (e: any) {
      last = e
      if (!shouldFallBack(e)) throw e
    }
  }
  throw last
}

async function geminiOnce(s: Settings, model: string, system: string, input: Input): Promise<Output> {
  const parts: any[] = []
  if (input.image) parts.push({ inline_data: { mime_type: 'image/jpeg', data: input.image } })
  parts.push({ text: input.text })
  const body: any = {
    system_instruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts }],
    generationConfig: input.web ? { temperature: 0.2 } : { temperature: 0.2, responseMimeType: 'application/json' },
  }
  if (input.web) body.tools = [{ google_search: {} }]
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.ai.keys.gemini! },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new ProviderError(json?.error?.message || `Gemini error ${res.status}`, res.status)
  const cand = json.candidates?.[0]
  const text = (cand?.content?.parts || []).map((p: any) => p.text || '').join('')
  if (!text) throw new ProviderError('Gemini returned no answer', 502)
  const sources: Source[] = (cand?.groundingMetadata?.groundingChunks || [])
    .map((c: any) => c.web)
    .filter(Boolean)
    .map((w: any) => ({ title: w.title || 'Source', url: w.uri }))
  return { text, sources }
}

const COMPAT_BASE: Partial<Record<Provider, string>> = {
  openai: 'https://api.openai.com/v1',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  mistral: 'https://api.mistral.ai/v1',
}

/** OpenAI-style chat completions: OpenAI, Groq, OpenRouter, Mistral */
async function callCompat(p: Provider, s: Settings, system: string, input: Input): Promise<Output> {
  const dataUrl = input.image ? `data:image/jpeg;base64,${input.image}` : ''
  const content: any[] = [{ type: 'text', text: input.text }]
  if (input.image) content.push({ type: 'image_url', image_url: p === 'mistral' ? dataUrl : { url: dataUrl } })
  const body: any = {
    model: s.ai.models[p],
    messages: [
      { role: 'system', content: system },
      { role: 'user', content },
    ],
  }
  if (p === 'openai' || p === 'mistral') body.response_format = { type: 'json_object' }
  if (p !== 'openai') body.temperature = 0.2
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Authorization: `Bearer ${s.ai.keys[p]}` }
  if (p === 'openrouter') headers['X-Title'] = 'Plate'
  const res = await fetch(`${COMPAT_BASE[p]}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body) })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new ProviderError(json?.error?.message || json?.message || `${PROVIDERS[p].name} error ${res.status}`, res.status)
  const msg = json.choices?.[0]?.message
  const text =
    typeof msg?.content === 'string' ? msg.content : Array.isArray(msg?.content) ? msg.content.map((c: any) => c.text || '').join('') : ''
  if (!text) throw new ProviderError(`${PROVIDERS[p].name} returned no answer`, 502)
  return { text, sources: [] }
}

async function callOne(p: Provider, s: Settings, system: string, input: Input): Promise<Output> {
  const web = input.web && PROVIDERS[p].web
  if (p === 'gemini') return callGemini(s, system, { ...input, web })
  if (p === 'anthropic') return callAnthropic(s, system, { ...input, web })
  return callCompat(p, s, system, { ...input, web: false })
}

/** Try each connected service in turn. Parsing happens inside the loop so unreadable output also moves on. */
async function callParsed<T>(s: Settings, system: string, input: Input, parse: (o: Output) => T): Promise<T> {
  if (!navigator.onLine) throw new Error('You’re offline. Try again when you have a connection.')
  const chain = providerChain(s)
  if (!chain.length) throw new Error('Connect a food recognition service in Settings.')
  let last: any
  for (const p of chain) {
    try {
      return parse(await callOne(p, s, system, input))
    } catch (e: any) {
      last = e
      if (!shouldFallBack(e)) throw e
    }
  }
  throw last
}

export function parseJSON(text: string): any {
  const cleaned = text.replace(/```(?:json)?/gi, '')
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error('Couldn’t read the result.')
  return JSON.parse(cleaned.slice(start, end + 1))
}

const num = (v: any) => {
  const n = typeof v === 'string' ? parseFloat(v) : v
  return typeof n === 'number' && isFinite(n) ? Math.max(0, n) : 0
}

function normalize(j: any, sources: Source[]): FoodAnalysis {
  const uniq: Source[] = []
  for (const src of sources) if (!uniq.find((u) => u.url === src.url)) uniq.push(src)
  return {
    name: String(j.name || 'Meal').slice(0, 60),
    servingLabel: j.servingLabel ? String(j.servingLabel) : undefined,
    calories: Math.round(num(j.calories)),
    protein: num(j.protein),
    carbs: num(j.carbs),
    fat: num(j.fat),
    fiber: num(j.fiber),
    sugar: num(j.sugar),
    sodium: num(j.sodium),
    healthScore: j.healthScore ? Math.min(10, Math.max(1, Math.round(num(j.healthScore)))) : undefined,
    confidence: ['high', 'medium', 'low'].includes(j.confidence) ? j.confidence : undefined,
    items: Array.isArray(j.items)
      ? j.items.slice(0, 12).map((i: any) => ({
          name: String(i.name || ''),
          amount: i.amount ? String(i.amount) : undefined,
          calories: num(i.calories),
          protein: num(i.protein),
          carbs: num(i.carbs),
          fat: num(i.fat),
        }))
      : undefined,
    notes: j.notes ? String(j.notes) : undefined,
    sources: uniq.slice(0, 3),
  }
}

export interface AnalyzeRequest {
  image?: Blob
  description?: string
  origin?: Origin
  restaurant?: string
  note?: string
  correction?: string
  previous?: Partial<FoodAnalysis>
}

export async function analyzeFood(req: AnalyzeRequest): Promise<FoodAnalysis> {
  const s = await getSettings()
  if (!hasRecognition(s)) throw new Error('Add a food recognition key in Settings to estimate meals.')
  const lines: string[] = []
  if (req.description) lines.push(`What I ate: ${req.description}`)
  if (req.origin === 'restaurant') {
    lines.push(
      req.restaurant
        ? `This is from the restaurant "${req.restaurant}". Use their official nutrition information for the matching menu item if it exists.`
        : 'This is restaurant food.',
    )
  } else if (req.origin === 'homemade') lines.push('This is homemade.')
  else if (req.origin === 'packaged') lines.push('This is a packaged product.')
  if (req.note) lines.push(`Note: ${req.note}`)
  if (req.correction) {
    lines.push(`Your previous estimate was: ${JSON.stringify(req.previous || {})}`)
    lines.push(`The person says: "${req.correction}". Give a corrected estimate.`)
  }
  if (!lines.length) lines.push('Estimate the nutrition of this meal.')
  const web = s.ai.webLookup && (req.origin === 'restaurant' || req.origin === 'packaged')
  const image = req.image ? await blobToBase64(req.image) : undefined
  return callParsed(s, SYSTEM, { image, text: lines.join('\n'), web }, (out) => normalize(parseJSON(out.text), out.sources))
}

export async function estimateWorkout(description: string): Promise<{ name: string; minutes: number; calories: number }> {
  const s = await getSettings()
  if (!hasRecognition(s)) throw new Error('Add a food recognition key in Settings to estimate workouts.')
  const p = await kvGet<Profile>('profile')
  const w = await db.weights.orderBy('time').last()
  const kg = w?.kg ?? p?.startWeightKg ?? 80
  const age = p ? ageFrom(p.birthday) : 30
  const system =
    'You estimate calories burned during exercise using MET values and the person\'s body data. Reply with ONLY JSON: {"name": string (short activity name), "minutes": number, "calories": number (active calories, excluding resting burn)}'
  const j = await callParsed(
    s,
    system,
    { text: `Person: ${p?.sex || 'unknown sex'}, ${age} years, ${kg.toFixed(1)} kg.\nWorkout: ${description}`, web: false },
    (out) => parseJSON(out.text),
  )
  return { name: String(j.name || 'Workout').slice(0, 40), minutes: Math.round(num(j.minutes)), calories: Math.round(num(j.calories)) }
}

export async function listModels(provider: Provider, key: string): Promise<string[]> {
  if (provider === 'anthropic') {
    const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, maxRetries: 0 })
    const ids: string[] = []
    for await (const m of client.models.list()) ids.push(m.id)
    return ids
  }
  if (provider === 'gemini') {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': key },
    })
    const j = await res.json()
    if (!res.ok) throw new Error(j?.error?.message || 'Invalid key')
    return (j.models || [])
      .filter((m: any) => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/.test(m.name) && !/(tts|image|embedding|audio|live)/.test(m.name))
      .map((m: any) => m.name.replace(/^models\//, ''))
      .reverse()
  }
  if (provider === 'openrouter') {
    const check = await fetch('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${key}` } })
    if (!check.ok) throw new Error('Invalid key')
    const j = await (await fetch('https://openrouter.ai/api/v1/models')).json()
    // Only free models that can see images
    return (j.data || [])
      .filter(
        (m: any) =>
          /:free$/.test(m.id) && +m.pricing?.prompt === 0 && +m.pricing?.completion === 0 && (m.architecture?.input_modalities || []).includes('image'),
      )
      .map((m: any) => m.id as string)
  }
  if (provider === 'mistral') {
    const res = await fetch('https://api.mistral.ai/v1/models', { headers: { Authorization: `Bearer ${key}` } })
    const j = await res.json()
    if (!res.ok) throw new Error(j?.message || 'Invalid key')
    const vision = (j.data || []).filter((m: any) => m.capabilities?.vision && m.capabilities?.completion_chat)
    return [...new Set<string>(vision.map((m: any) => m.id))]
  }
  if (provider === 'groq') {
    const res = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${key}` } })
    const j = await res.json()
    if (!res.ok) throw new Error(j?.error?.message || 'Invalid key')
    return (j.data || []).map((m: any) => m.id as string).filter((id: string) => !/(whisper|tts|guard|embed|orpheus|playai|distil)/i.test(id))
  }
  const res = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } })
  const j = await res.json()
  if (!res.ok) throw new Error(j?.error?.message || 'Invalid key')
  return (j.data || [])
    .map((m: any) => m.id as string)
    .filter((id: string) => /^(gpt|o\d|chatgpt)/.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding|instruct)/.test(id))
    .sort()
    .reverse()
}

/* ---------- background analysis of logged entries ---------- */

const running = new Set<string>()

export async function runAnalysis(id: string, extra?: { correction?: string }) {
  if (running.has(id)) return
  running.add(id)
  try {
    const e = await db.entries.get(id)
    if (!e) return
    await db.entries.update(id, { status: 'analyzing', error: undefined })
    const r = await analyzeFood({
      image: e.photo,
      description: e.description,
      origin: e.origin,
      restaurant: e.restaurant,
      note: e.userNote,
      correction: extra?.correction,
      previous: extra?.correction
        ? { name: e.name, calories: e.calories, protein: e.protein, carbs: e.carbs, fat: e.fat, items: e.items }
        : undefined,
    })
    const patch: Partial<Entry> = {
      status: 'done',
      name: r.name,
      servingLabel: r.servingLabel,
      calories: r.calories,
      protein: r.protein,
      carbs: r.carbs,
      fat: r.fat,
      fiber: r.fiber,
      sugar: r.sugar,
      sodium: r.sodium,
      healthScore: r.healthScore,
      confidence: r.confidence,
      items: r.items,
      notes: r.notes,
      sources: r.sources,
      unit: 'serving',
      quantity: extra?.correction ? e.quantity || 1 : 1,
    }
    await db.entries.update(id, patch)
  } catch (err: any) {
    await db.entries.update(id, { status: 'error', error: friendlyError(err) })
  } finally {
    running.delete(id)
  }
}

export function friendlyError(err: any): string {
  const m = String(err?.message || err || '')
  if (/401|authentication|invalid.*key|API key/i.test(m)) return 'The recognition key was rejected. Check it in Settings.'
  if (/429|rate|quota|exhausted|limit/i.test(m)) return 'Free limit reached for now. Connect another free service in Settings, or try again later.'
  if (/credit|billing|balance/i.test(m)) return 'Your API account is out of credit.'
  if (/fetch|network|Failed to fetch|offline/i.test(m)) return 'No connection. Tap to try again.'
  return m.length > 120 ? m.slice(0, 117) + '…' : m || 'Something went wrong.'
}

/** Resume anything that was mid-analysis when the app was closed */
export async function resumePending() {
  const pending = await db.entries.where('id').notEqual('').filter((e) => e.status === 'analyzing').toArray()
  for (const e of pending) runAnalysis(e.id)
}
