/**
 * Shopify connect — the Authorization Code Grant, as shopify.dev describes it
 * (…/authentication-authorization/access-tokens/authorization-code-grant,
 * …/authenticate-standalone-apps) and as Shopify's own library does it
 * (shopify-app-js: lib/auth/oauth/oauth.ts, lib/utils/hmac-validator.ts):
 *
 * 1. Sol sends the owner to https://{shop}/admin/oauth/authorize with
 *    client_id, scope, redirect_uri, state (a nonce kept in an HttpOnly
 *    cookie). No grant_options[] = an OFFLINE token (the shop's, not a person's).
 * 2. Shopify calls back with code, hmac, shop, state, timestamp (+ host…).
 *    Checked: state = the cookie's (constant time), shop = an anchored
 *    *.myshopify.com host, hmac = hex HMAC-SHA256 with the client secret over
 *    every OTHER parameter, sorted, `k=v` joined by `&` (URLSearchParams
 *    encoding, `+` as `%20`), timestamp within `CALLBACK_MAX_AGE_S`.
 * 3. POST https://{shop}/admin/oauth/access_token, JSON
 *    { client_id, client_secret, code, expiring: '1' } → access_token,
 *    scope, expires_in (3600), refresh_token, refresh_token_expires_in (90 days).
 * 4. Refresh before expiry: POST the same URL, form-encoded client_id,
 *    client_secret, grant_type=refresh_token, refresh_token → a NEW pair (the
 *    refresh token rotates). 401 {"error":"invalid_request"} = the refresh
 *    token is dead: the owner connects again.
 *
 * Pure apart from the `fetch` passed in (tests mock it; nothing here calls
 * Shopify by itself). Tokens are returned to the caller, who stores them in
 * the Vault — never in a table, a log or an audit row.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import { isShopDomain, SHOPIFY_CALLBACK_PATH, SHOPIFY_SCOPES, type ShopifyAppConfig } from './config'

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  status: number
  text: () => Promise<string>
}>

/** Shopify's library allows 90 s of clock difference; the redirect is immediate. */
export const CALLBACK_MAX_AGE_S = 300
const TOKEN_TIMEOUT_MS = 15_000

export function redirectUri(cfg: ShopifyAppConfig): string {
  return `${cfg.appUrl}${SHOPIFY_CALLBACK_PATH}`
}

export function authorizeUrl(cfg: ShopifyAppConfig, shop: string, state: string): string {
  if (!isShopDomain(shop)) throw new Error('bad_shop')
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    scope: SHOPIFY_SCOPES.join(','),
    redirect_uri: redirectUri(cfg),
    state,
  })
  return `https://${shop}/admin/oauth/authorize?${q.toString()}`
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8')
  const y = Buffer.from(b, 'utf8')
  return x.length === y.length && timingSafeEqual(x, y)
}

/** The message Shopify signs: every parameter but hmac / signature, sorted, URL-encoded, `&`-joined. */
export function queryHmacMessage(params: URLSearchParams): string {
  const keys = [...new Set([...params.keys()])].filter((k) => k !== 'hmac' && k !== 'signature').sort((a, b) => a.localeCompare(b))
  const out = new URLSearchParams()
  for (const k of keys) for (const v of params.getAll(k)) out.append(k, v)
  return out.toString().replace(/\+/g, '%20')
}

export function queryHmac(params: URLSearchParams, secret: string): string {
  return createHmac('sha256', secret).update(queryHmacMessage(params), 'utf8').digest('hex')
}

/** A request signed by Shopify (the OAuth callback, the App URL launch): hmac + shop + fresh timestamp. */
export function verifyShopifyQuery(
  params: URLSearchParams,
  secret: string,
  nowS: number,
): { ok: true; shop: string } | { ok: false; error: 'bad_hmac' | 'bad_shop' | 'stale' } {
  const hmac = params.get('hmac') ?? ''
  if (!/^[0-9a-f]{64}$/i.test(hmac) || !safeEqual(hmac.toLowerCase(), queryHmac(params, secret))) {
    return { ok: false, error: 'bad_hmac' }
  }
  const shop = params.get('shop') ?? ''
  if (!isShopDomain(shop)) return { ok: false, error: 'bad_shop' }
  const ts = Number(params.get('timestamp'))
  if (!Number.isInteger(ts) || Math.abs(nowS - ts) > CALLBACK_MAX_AGE_S) return { ok: false, error: 'stale' }
  return { ok: true, shop: shop.toLowerCase() }
}

/** What the start route keeps in its cookie: the nonce, the Sol shop and the Shopify store it asked for. */
export type OAuthState = { nonce: string; tenantId: string; shop: string }

export function encodeStateCookie(s: OAuthState): string {
  return [s.nonce, s.tenantId, s.shop].join('|')
}

export function decodeStateCookie(v: string | null | undefined): OAuthState | null {
  const parts = (v ?? '').split('|')
  if (parts.length !== 3 || parts.some((p) => !p)) return null
  return { nonce: parts[0], tenantId: parts[1], shop: parts[2] }
}

export type CallbackCheck =
  | { ok: true; shop: string; code: string }
  | { ok: false; error: 'denied' | 'missing' | 'state_mismatch' | 'shop_mismatch' | 'tenant_mismatch' | 'bad_hmac' | 'bad_shop' | 'stale' }

/** Every check of the callback, before the code is exchanged. */
export function checkCallback(args: {
  params: URLSearchParams
  cookie: OAuthState | null
  activeTenantId: string
  secret: string
  nowS: number
}): CallbackCheck {
  const { params, cookie } = args
  if (params.get('error')) return { ok: false, error: 'denied' }
  const code = params.get('code')
  const state = params.get('state')
  if (!code || !state || !cookie) return { ok: false, error: 'missing' }
  if (!safeEqual(state, cookie.nonce)) return { ok: false, error: 'state_mismatch' }
  const signed = verifyShopifyQuery(params, args.secret, args.nowS)
  if (!signed.ok) return signed
  if (signed.shop !== cookie.shop) return { ok: false, error: 'shop_mismatch' }
  if (cookie.tenantId !== args.activeTenantId) return { ok: false, error: 'tenant_mismatch' }
  return { ok: true, shop: signed.shop, code }
}

export type TokenSet = {
  accessToken: string
  refreshToken: string
  scope: string
  /** Absolute moments (ms since epoch). */
  expiresAtMs: number
  refreshExpiresAtMs: number
}

export type TokenResult =
  | { ok: true; tokens: TokenSet }
  /** dead = the refresh token is expired / refused: connect again. retryable = no answer / 5xx. */
  | { ok: false; error: string; retryable: boolean; dead?: boolean }

function parseTokens(body: string, nowMs: number): TokenSet | null {
  let j: Record<string, unknown>
  try {
    j = JSON.parse(body) as Record<string, unknown>
  } catch {
    return null
  }
  const access = typeof j.access_token === 'string' ? j.access_token : ''
  const refresh = typeof j.refresh_token === 'string' ? j.refresh_token : ''
  const expiresIn = typeof j.expires_in === 'number' ? j.expires_in : NaN
  const refreshIn = typeof j.refresh_token_expires_in === 'number' ? j.refresh_token_expires_in : NaN
  // An expiring offline token always has all four (a non-expiring one has no
  // refresh token: refused — new apps must use expiring tokens).
  if (!access || !refresh || !Number.isFinite(expiresIn) || !Number.isFinite(refreshIn)) return null
  return {
    accessToken: access,
    refreshToken: refresh,
    scope: typeof j.scope === 'string' ? j.scope : '',
    expiresAtMs: nowMs + expiresIn * 1000,
    refreshExpiresAtMs: nowMs + refreshIn * 1000,
  }
}

async function tokenCall(fetchFn: FetchLike, shop: string, headers: Record<string, string>, body: string, nowMs: number): Promise<TokenResult> {
  if (!isShopDomain(shop)) return { ok: false, error: 'bad_shop', retryable: false }
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), TOKEN_TIMEOUT_MS)
  try {
    const res = await fetchFn(`https://${shop}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { Accept: 'application/json', ...headers },
      body,
      signal: ac.signal,
    })
    const text = await res.text()
    if (res.status >= 500 || res.status === 429) return { ok: false, error: `http_${res.status}`, retryable: true }
    // shopify.dev: 401 {"error":"invalid_request"} = the refresh token is expired or invalid.
    if (res.status === 401) return { ok: false, error: 'http_401', retryable: false, dead: true }
    if (res.status !== 200) return { ok: false, error: `http_${res.status}`, retryable: false }
    const tokens = parseTokens(text, nowMs)
    return tokens ? { ok: true, tokens } : { ok: false, error: 'bad_token_answer', retryable: false }
  } catch {
    return { ok: false, error: 'no_answer', retryable: true }
  } finally {
    clearTimeout(timer)
  }
}

/** Step 3: the code for an EXPIRING offline token. */
export function exchangeCode(fetchFn: FetchLike, cfg: ShopifyAppConfig, shop: string, code: string, nowMs: number): Promise<TokenResult> {
  return tokenCall(
    fetchFn,
    shop,
    { 'Content-Type': 'application/json' },
    JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code, expiring: '1' }),
    nowMs,
  )
}

/** Step 4: a new pair from the refresh token (it rotates: store BOTH). */
export function refreshTokens(fetchFn: FetchLike, cfg: ShopifyAppConfig, shop: string, refreshToken: string, nowMs: number): Promise<TokenResult> {
  const body = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  }).toString()
  return tokenCall(fetchFn, shop, { 'Content-Type': 'application/x-www-form-urlencoded' }, body, nowMs)
}

/** Refresh this long before the access token runs out. */
export const REFRESH_MARGIN_MS = 5 * 60_000

export function needsRefresh(expiresAtMs: number | null, nowMs: number): boolean {
  return expiresAtMs == null || expiresAtMs - nowMs < REFRESH_MARGIN_MS
}
