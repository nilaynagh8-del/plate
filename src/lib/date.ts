export const pad = (n: number) => String(n).padStart(2, '0')

/** Local calendar date as YYYY-MM-DD */
export function iso(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function parseISO(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(s: string, n: number): string {
  const d = parseISO(s)
  d.setDate(d.getDate() + n)
  return iso(d)
}

/** a - b in whole days */
export function diffDays(a: string, b: string): number {
  return Math.round((parseISO(a).getTime() - parseISO(b).getTime()) / 86400000)
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function fmtShort(s: string): string {
  const d = parseISO(s)
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`
}

export function fmtLong(s: string): string {
  const d = parseISO(s)
  const y = d.getFullYear() !== new Date().getFullYear() ? `, ${d.getFullYear()}` : ''
  return `${MONTHS[d.getMonth()]} ${d.getDate()}${y}`
}

export function fmtDay(s: string): string {
  const t = iso()
  if (s === t) return 'Today'
  if (s === addDays(t, -1)) return 'Yesterday'
  if (s === addDays(t, 1)) return 'Tomorrow'
  const d = parseISO(s)
  return `${WEEKDAYS[d.getDay()].slice(0, 3)}, ${fmtShort(s)}`
}

export function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

export function startOfWeek(s: string, weekStart: number): string {
  const d = parseISO(s)
  const delta = (d.getDay() - weekStart + 7) % 7
  return addDays(s, -delta)
}

export function ageFrom(birthday: string, on: string = iso()): number {
  const b = parseISO(birthday)
  const t = parseISO(on)
  let a = t.getFullYear() - b.getFullYear()
  if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) a--
  return a
}

/** Combine a YYYY-MM-DD with the current clock time, for entries logged on past days */
export function tsFor(date: string): number {
  const now = new Date()
  if (date === iso(now)) return now.getTime()
  const d = parseISO(date)
  d.setHours(now.getHours(), now.getMinutes())
  return d.getTime()
}
