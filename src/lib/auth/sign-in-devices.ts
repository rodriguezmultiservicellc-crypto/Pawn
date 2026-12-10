/**
 * Sign-ins on devices (patches/0225): naming a device from its browser
 * string, the reasons a sign-in is ended, and reading a sign-in's id from
 * its access token. Pure — used by the server and the browser.
 */

export const SESSION_END_REASONS = ['other_device', 'everywhere', 'by_owner', 'deactivated'] as const
export type SessionEndReason = (typeof SESSION_END_REASONS)[number]

/** What `session_status()` answers: still open, why it ended, or just gone. */
export type SessionStatus = 'alive' | SessionEndReason | 'gone'

export function isSessionStatus(v: unknown): v is SessionStatus {
  return v === 'alive' || v === 'gone' || (SESSION_END_REASONS as readonly unknown[]).includes(v)
}

export type DeviceName = { browser: string | null; os: string | null }

/** One open sign-in, as the screens show it. */
export type SignInDevice = DeviceName & {
  id: string
  signedInAt: string
  lastActiveAt: string | null
  ip: string | null
  /** The device this request came from. */
  current: boolean
}

/** "Chrome" / "Windows" from a user agent; null when it says nothing known. */
export function deviceName(userAgent: string | null | undefined): DeviceName {
  const ua = userAgent ?? ''
  if (!ua) return { browser: null, os: null }
  const os = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(ua)
            ? 'Mac'
            : /CrOS/.test(ua)
              ? 'Chromebook'
              : /Linux/.test(ua)
                ? 'Linux'
                : null
  // Order matters: Edge and Opera also say "Chrome", Chrome also says "Safari".
  const browser = /Edg(e|A|iOS)?\//.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/.test(ua)
      ? 'Opera'
      : /SamsungBrowser\//.test(ua)
        ? 'Samsung Internet'
        : /Firefox\/|FxiOS\//.test(ua)
          ? 'Firefox'
          : /Chrome\/|CriOS\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : null
  return { browser, os }
}

/** The sign-in id (`session_id` claim) inside an access token, or null. */
export function sessionIdOfToken(accessToken: string | null | undefined): string | null {
  if (!accessToken) return null
  const part = accessToken.split('.')[1]
  if (!part) return null
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const json =
      typeof atob === 'function'
        ? atob(b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '='))
        : Buffer.from(b64, 'base64').toString('utf8')
    const id = (JSON.parse(json) as { session_id?: unknown }).session_id
    return typeof id === 'string' && UUID.test(id) ? id : null
  } catch {
    return null
  }
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
