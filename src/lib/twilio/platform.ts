import 'server-only'

/**
 * Sol's own way into RMS's Twilio account (rule 17 standing exception, Eddy
 * 2026-12-17; plan docs/superpowers/plans/2026-12-17-sol-texting-isv.md).
 *
 * Sol is an ISV in RMS's account: every store that texts gets its own
 * subaccount (made by Sol). Sol reaches the account ONLY with its own MAIN API
 * key — `TWILIO_ACCOUNT_SID` (RMS's AC…), `TWILIO_API_KEY_SID` (SK…),
 * `TWILIO_API_KEY_SECRET` — never RMS's auth token, so the key can be turned
 * off without touching Luna Azul. The values are Sensitive on Vercel: only
 * the server reads them.
 *
 * This file is only the connection. A store's own (per-tenant) Twilio
 * settings are core.ts and stay as they are until that store is moved.
 */

const API = 'https://api.twilio.com/2010-04-01'

export type PlatformTwilio = { accountSid: string; authorization: string }

/** The connection, or null while the three values are not all set. */
export function platformTwilio(): PlatformTwilio | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim()
  const keySid = process.env.TWILIO_API_KEY_SID?.trim()
  const secret = process.env.TWILIO_API_KEY_SECRET?.trim()
  if (!accountSid || !keySid || !secret) return null
  if (!/^AC[0-9a-f]{32}$/i.test(accountSid) || !/^SK[0-9a-f]{32}$/i.test(keySid)) return null
  return { accountSid, authorization: `Basic ${Buffer.from(`${keySid}:${secret}`).toString('base64')}` }
}

/**
 * RMS's account SID + Sol's SECONDARY auth token (`TWILIO_AUTH_TOKEN_SECONDARY`,
 * Sensitive on Vercel; Eddy, 2026-12-17), as a Basic header — or null. Used
 * ONLY to create / find a store's subaccount (onboarding `main_token`): Twilio
 * gives the new subaccount's auth token only to an auth-token request. Luna
 * Azul keeps RMS's primary token; deleting this one never touches it. Never
 * "Promote to primary" it in Twilio.
 */
export function platformTwilioTokenAuth(): string | null {
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim()
  const token = process.env.TWILIO_AUTH_TOKEN_SECONDARY?.trim()
  if (!accountSid || !token || !/^AC[0-9a-f]{32}$/i.test(accountSid) || !/^[0-9a-f]{32}$/i.test(token)) return null
  return `Basic ${Buffer.from(`${accountSid}:${token}`).toString('base64')}`
}

export type PlatformTwilioCheck =
  | { status: 'not_set_up' }
  | { status: 'ok'; name: string; balance: number | null; currency: string | null }
  | { status: 'auth_failed' | 'suspended' | 'error'; detail: string }

/**
 * Read-only: the account behind Sol's key answers, is active, and its balance
 * (every store's subaccount bills to it). Never throws.
 */
export async function checkPlatformTwilio(timeoutMs = 8000): Promise<PlatformTwilioCheck> {
  const tw = platformTwilio()
  if (!tw) return { status: 'not_set_up' }
  const get = (path: string) =>
    fetch(`${API}/Accounts/${tw.accountSid}${path}`, {
      headers: { Authorization: tw.authorization },
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    })
  try {
    const acc = await get('.json')
    if (acc.status === 401 || acc.status === 403) return { status: 'auth_failed', detail: `HTTP ${acc.status}` }
    if (!acc.ok) return { status: 'error', detail: `HTTP ${acc.status}` }
    const a = (await acc.json()) as { friendly_name?: string; status?: string }
    if (a.status && a.status !== 'active') return { status: 'suspended', detail: a.status }
    let balance: number | null = null
    let currency: string | null = null
    const bal = await get('/Balance.json')
    if (bal.ok) {
      const b = (await bal.json()) as { balance?: string; currency?: string }
      const n = Number(b.balance)
      balance = Number.isFinite(n) ? n : null
      currency = b.currency ?? null
    }
    return { status: 'ok', name: a.friendly_name ?? '', balance, currency }
  } catch (e) {
    return { status: 'error', detail: e instanceof Error ? e.message.slice(0, 120) : 'error' }
  }
}

/** Below this the health check warns: every store's texts stop when the balance runs out. */
export const TWILIO_LOW_BALANCE = 20
