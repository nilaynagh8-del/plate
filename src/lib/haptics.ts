/**
 * iOS Safari has no Vibration API, but toggling an <input type="checkbox" switch> (iOS 18+)
 * fires the system selection haptic. Must run inside a user gesture.
 */
let label: HTMLLabelElement | null = null

export function haptic() {
  try {
    if ('vibrate' in navigator && typeof navigator.vibrate === 'function' && !/iPhone|iPad/.test(navigator.userAgent)) {
      navigator.vibrate(8)
      return
    }
    if (!label) {
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.setAttribute('switch', '')
      input.id = '__haptic'
      input.style.cssText = 'position:fixed;opacity:0;pointer-events:none;width:0;height:0'
      label = document.createElement('label')
      label.htmlFor = '__haptic'
      label.style.cssText = 'position:fixed;opacity:0;pointer-events:none;width:0;height:0'
      document.body.append(input, label)
    }
    label.click()
  } catch {}
}
