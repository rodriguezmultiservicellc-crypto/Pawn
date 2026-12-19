/**
 * Instagram API with Unified Login — the sign-in round trip (patches/0335).
 * Pure: URLs, the state cookie, the callback checks and how Meta's answers
 * are read. Checked against Meta's docs on 2026-12-19:
 *
 *   authorize  https://www.facebook.com/dialog/oauth?client_id=<META app id>
 *              &config_id=<login configuration>&redirect_uri=…&response_type=code
 *              (no `scope`: the configuration carries the permissions)
 *   token      GET <graph>/oauth/access_token?client_id&client_secret&code
 *              → a business integration system-user token; its lifetime is the
 *              configuration's (never, or 60 days). There is no refresh call.
 *   accounts   GET <graph>/me/assigned_instagram_accounts?fields=id,username
 *
 * Not stated on those pages and relied on here (standard for this dialog):
 * `state` is echoed back, and `redirect_uri` is accepted on the code exchange.
 */

import { timingSafeEqual } from 'node:crypto'
import { META_DIALOG, META_GRAPH, type MetaAppConfig } from './config'
import type { SharedAccount, SocialError } from './channels'

export function redirectUri(cfg: MetaAppConfig): string {
  return `${cfg.appUrl}/api/social/instagram/callback`
}

export function authorizeUrl(cfg: MetaAppConfig, state: string): string {
  const u = new URL(META_DIALOG)
  u.searchParams.set('client_id', cfg.appId)
  u.searchParams.set('config_id', cfg.igConfigId)
  u.searchParams.set('redirect_uri', redirectUri(cfg))
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('state', state)
  return u.toString()
}

/** The code exchange. Server side only: it carries the app secret. */
export function tokenUrl(cfg: MetaAppConfig, code: string): string {
  const u = new URL(`${META_GRAPH}/oauth/access_token`)
  u.searchParams.set('client_id', cfg.appId)
  u.searchParams.set('client_secret', cfg.appSecret)
  u.searchParams.set('redirect_uri', redirectUri(cfg))
  u.searchParams.set('code', code)
  return u.toString()
}

// ── The state cookie: who started this, and a one-time nonce ─────────────────
// A store's owner (its Sol store), or the superadmin connecting one of SOL'S
// OWN accounts on Admin > Instagram (`platform`, patches/0337).

export type SocialState = { nonce: string; tenantId: string } | { nonce: string; platform: true }

export function encodeStateCookie(s: SocialState): string {
  return Buffer.from(JSON.stringify(s), 'utf8').toString('base64url')
}

export function decodeStateCookie(v: string | null | undefined): SocialState | null {
  if (!v || v.length > 600) return null
  try {
    const o = JSON.parse(Buffer.from(v, 'base64url').toString('utf8')) as { nonce?: unknown; tenantId?: unknown; platform?: unknown }
    if (typeof o.nonce !== 'string' || o.nonce.length < 16 || o.nonce.length > 128) return null
    if (o.platform === true) return o.tenantId === undefined ? { nonce: o.nonce, platform: true } : null
    if (typeof o.tenantId !== 'string' || !/^[0-9a-f-]{36}$/i.test(o.tenantId)) return null
    return { nonce: o.nonce, tenantId: o.tenantId }
  } catch {
    return null
  }
}

function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8')
  const y = Buffer.from(b, 'utf8')
  return x.length === y.length && timingSafeEqual(x, y)
}

export type CallbackCheck = { ok: true; code: string } | { ok: false; error: SocialError }

/** Before the code is used: the owner said yes, the state is the cookie's
 *  nonce, and the store that started it is still the active one. */
export function checkCallback(args: { params: URLSearchParams; cookie: SocialState | null; activeTenantId: string }): CallbackCheck {
  const { params, cookie } = args
  if (params.get('error') || params.get('error_reason')) return { ok: false, error: 'denied' }
  // A sign-in started on Admin > Instagram is never a store's.
  if (!cookie || 'platform' in cookie) return { ok: false, error: 'bad_state' }
  if (!stateMatches(params, cookie.nonce)) return { ok: false, error: 'bad_state' }
  if (cookie.tenantId !== args.activeTenantId) return { ok: false, error: 'store_changed' }
  return codeOf(params)
}

/** The same for a sign-in started on Admin > Instagram (the route checks the superadmin). */
export function checkPlatformCallback(args: { params: URLSearchParams; cookie: SocialState | null }): CallbackCheck {
  const { params, cookie } = args
  if (params.get('error') || params.get('error_reason')) return { ok: false, error: 'denied' }
  if (!cookie || !('platform' in cookie)) return { ok: false, error: 'bad_state' }
  if (!stateMatches(params, cookie.nonce)) return { ok: false, error: 'bad_state' }
  return codeOf(params)
}

function stateMatches(params: URLSearchParams, nonce: string): boolean {
  const state = params.get('state') ?? ''
  return !!state && sameText(state, nonce)
}

function codeOf(params: URLSearchParams): CallbackCheck {
  const code = params.get('code') ?? ''
  if (!code || code.length > 2000) return { ok: false, error: 'missing' }
  return { ok: true, code }
}

// ── Reading Meta's answers ───────────────────────────────────────────────────

export type TokenRead = { ok: true; accessToken: string; expiresAt: string | null } | { ok: false }

/** `{ access_token, expires_in? }`. No expires_in = a token that does not expire. */
export function readToken(json: unknown, nowMs: number): TokenRead {
  const o = (json ?? {}) as { access_token?: unknown; expires_in?: unknown }
  if (typeof o.access_token !== 'string' || o.access_token.length < 20 || o.access_token.length > 1000) return { ok: false }
  const secs = typeof o.expires_in === 'number' && Number.isFinite(o.expires_in) && o.expires_in > 0 ? o.expires_in : null
  return { ok: true, accessToken: o.access_token, expiresAt: secs == null ? null : new Date(nowMs + secs * 1000).toISOString() }
}

/** `{ data: [ { id, username } ] }` → the well-formed accounts, at most 25. */
export function readAccounts(json: unknown): SharedAccount[] {
  const data = (json as { data?: unknown })?.data
  if (!Array.isArray(data)) return []
  const out: SharedAccount[] = []
  for (const r of data) {
    const id = typeof r?.id === 'string' ? r.id : typeof r?.id === 'number' ? String(r.id) : ''
    const username = typeof r?.username === 'string' ? r.username.trim() : ''
    if (/^\d{1,64}$/.test(id) && username && username.length <= 120 && !out.some((a) => a.id === id)) out.push({ id, username })
  }
  return out.slice(0, 25)
}

export type AccountProfile = { username: string; pictureUrl: string | null }

/** `{ username, profile_picture_url? }` of one Instagram account. */
export function readProfile(json: unknown): AccountProfile | null {
  const o = (json ?? {}) as { username?: unknown; profile_picture_url?: unknown }
  if (typeof o.username !== 'string' || !o.username.trim() || o.username.length > 120) return null
  const pic = typeof o.profile_picture_url === 'string' && /^https:\/\//.test(o.profile_picture_url) && o.profile_picture_url.length <= 2000 ? o.profile_picture_url : null
  return { username: o.username.trim(), pictureUrl: pic }
}

/**
 * What a failed Graph call means.
 *   auth       Meta REFUSED the token (revoked, expired, app removed): the
 *              account needs reconnecting. OAuthException code 190 / 102, or
 *              HTTP 401.
 *   transient  nothing is known (5xx, rate limit codes 4 / 17 / 32 / 613, a
 *              timeout, an answer that is not JSON): change nothing, try later.
 *   refused    any other 4xx: this call was not accepted.
 */
export type GraphFailure = 'auth' | 'transient' | 'refused'

export function graphFailure(status: number, json: unknown): GraphFailure {
  const err = (json as { error?: { code?: unknown; type?: unknown } } | null)?.error
  const code = typeof err?.code === 'number' ? err.code : null
  if (code === 190 || code === 102 || status === 401) return 'auth'
  if (status >= 500 || status === 429 || status === 0) return 'transient'
  if (code === 4 || code === 17 || code === 32 || code === 613 || code === 1 || code === 2) return 'transient'
  return 'refused'
}
