/** Where is Plate running, and can it be installed? */

// In development, ?ua=... simulates another device's user agent for testing
const ua = (import.meta.env.DEV && new URLSearchParams(location.search).get('ua')) || navigator.userAgent

/** iPhone / iPod, or an iPad (which may pretend to be a Mac in "desktop" mode) */
export const isIOS =
  /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)

export const isAndroid = /Android/i.test(ua)

export const isMobile = isIOS || isAndroid || (navigator.maxTouchPoints > 1 && matchMedia('(pointer: coarse)').matches && innerWidth < 900)

export function isStandalone(): boolean {
  return (
    (navigator as any).standalone === true ||
    matchMedia('(display-mode: standalone)').matches ||
    matchMedia('(display-mode: fullscreen)').matches ||
    matchMedia('(display-mode: minimal-ui)').matches
  )
}

/** Which iOS browser this is, so the steps match what's on screen */
export type IOSBrowser = 'safari' | 'chrome' | 'firefox' | 'edge' | 'inapp'
export function iosBrowser(): IOSBrowser {
  if (/CriOS/i.test(ua)) return 'chrome'
  if (/FxiOS/i.test(ua)) return 'firefox'
  if (/EdgiOS/i.test(ua)) return 'edge'
  // Instagram, Facebook, Messenger, TikTok, Snapchat, Google app, LinkedIn, Line, etc.
  if (/(FBAN|FBAV|Instagram|Messenger|TikTok|musical_ly|Snapchat|GSA\/|LinkedInApp|Line\/|Twitter|WhatsApp)/i.test(ua)) return 'inapp'
  if (!/Safari/i.test(ua)) return 'inapp'
  return 'safari'
}

/** iOS major version, e.g. 26 */
export function iosVersion(): number {
  const m = ua.match(/OS (\d+)_/)
  return m ? parseInt(m[1], 10) : 0
}

/* Android / desktop Chrome: the browser hands us an install prompt we can trigger from a button */
let deferred: any = null
const listeners = new Set<() => void>()
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  deferred = e
  listeners.forEach((l) => l())
})
window.addEventListener('appinstalled', () => {
  deferred = null
  listeners.forEach((l) => l())
})

export function canPromptInstall() {
  return !!deferred
}
export function onInstallAvailable(fn: () => void) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false
  deferred.prompt()
  const choice = await deferred.userChoice.catch(() => null)
  deferred = null
  return choice?.outcome === 'accepted'
}

/** Show the install guide? Only on phones/tablets running in a browser tab. */
export function shouldOfferInstall(): boolean {
  return isMobile && !isStandalone()
}
