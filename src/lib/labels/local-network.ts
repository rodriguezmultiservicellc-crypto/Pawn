/**
 * Chrome's local network permission (Eddy, 2026-12-16: the DYMO "is not
 * installed" when it was — Sol had moved to app.soljewelrysuite.com and Chrome
 * had not allowed that address to reach the printer apps on this computer).
 *
 * Since Chrome 142 a public site must be allowed ("Local network access",
 * later split into "local-network" / "loopback-network") before it can call
 * DYMO Connect or Zebra Browser Print on 127.0.0.1. A blocked call looks
 * exactly like an app that is not running, so when a call fails we ask the
 * browser: any of those permissions DENIED = the browser blocked it. A
 * browser that does not know the permission answers "not blocked".
 */

const NAMES = ['local-network-access', 'loopback-network', 'local-network'] as const

export async function localNetworkBlocked(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) return false
  for (const name of NAMES) {
    try {
      const status = await navigator.permissions.query({ name: name as PermissionName })
      if (status.state === 'denied') return true
    } catch {
      // This browser does not know this permission name.
    }
  }
  return false
}
