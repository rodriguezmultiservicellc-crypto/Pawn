/**
 * The bridge to RingCentral's Embeddable softphone (patches/0324). BROWSER
 * ONLY (touches `document`): call from effects and click handlers.
 *
 * PhoneSoftphone injects RingCentral's adapter once; the adapter mounts an
 * iframe `rc-widget-adapter-frame`. Dialing is the documented window message
 * `rc-adapter-new-call` (`toCall: true` calls at once); a ringing call is the
 * `rc-call-ring-notify` message (only in the widget's Browser calling mode).
 */

export const RC_ADAPTER_SRC = 'https://apps.ringcentral.com/integration/ringcentral-embeddable/latest/adapter.js'
export const RC_ADAPTER_ID = 'rc-embeddable-adapter'
export const RC_FRAME_ID = 'rc-widget-adapter-frame'
/** Whether the person keeps the softphone shown (this browser). */
export const SOFTPHONE_SHOWN_KEY = 'sol-softphone-shown'
/** Fired in this tab when that choice changes (the storage event covers other tabs). */
export const SOFTPHONE_CHANGE_EVENT = 'sol:softphone-change'

export function softphoneShown(): boolean {
  try {
    return localStorage.getItem(SOFTPHONE_SHOWN_KEY) === '1'
  } catch {
    return false
  }
}

export function setSoftphoneShown(shown: boolean): void {
  try {
    localStorage.setItem(SOFTPHONE_SHOWN_KEY, shown ? '1' : '0')
  } catch {
    // private mode: the choice just is not kept
  }
  window.dispatchEvent(new Event(SOFTPHONE_CHANGE_EVENT))
}

export function subscribeSoftphoneShown(onChange: () => void): () => void {
  window.addEventListener('storage', onChange)
  window.addEventListener(SOFTPHONE_CHANGE_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(SOFTPHONE_CHANGE_EVENT, onChange)
  }
}

export function softphoneReady(): boolean {
  return typeof document !== 'undefined' && !!document.getElementById(RC_FRAME_ID)
}

/** Call a number through the softphone. false = the softphone is not on this page. */
export function dialWithSoftphone(phoneNumber: string): boolean {
  if (typeof document === 'undefined') return false
  const frame = document.getElementById(RC_FRAME_ID) as HTMLIFrameElement | null
  if (!frame?.contentWindow) return false
  // '*' like Luna Azul's proven bridge: the frame is found by its id, and the
  // widget's page may be served from another RingCentral host.
  frame.contentWindow.postMessage({ type: 'rc-adapter-new-call', phoneNumber, toCall: true }, '*')
  setSoftphoneShown(true)
  return true
}
