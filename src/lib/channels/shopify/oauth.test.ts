/**
 * Shopify connect (authorization code grant) with fetch MOCKED — no request
 * leaves the test, no real token exists.
 */
import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { missingScopes, normalizeShopDomain, shopifyAppConfig, SHOPIFY_API_VERSION, topicHeaderOf } from './config'
import {
  authorizeUrl,
  checkCallback,
  decodeStateCookie,
  encodeStateCookie,
  exchangeCode,
  needsRefresh,
  queryHmac,
  queryHmacMessage,
  refreshTokens,
  verifyShopifyQuery,
  type FetchLike,
} from './oauth'

const CFG = { clientId: 'cid_test', clientSecret: 'shh_test_secret', appUrl: 'https://app.example.com' }
const NOW_S = 1_800_000_000
const SHOP = 'x71js0-1x.myshopify.com'

function signed(params: Record<string, string>, secret = CFG.clientSecret): URLSearchParams {
  const p = new URLSearchParams(params)
  p.set('hmac', queryHmac(p, secret))
  return p
}

type Call = { url: string; method: string; headers: Record<string, string>; body?: string }
function mockFetch(status: number, body: unknown, calls: Call[] = []): FetchLike {
  return async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body })
    return { status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) }
  }
}

describe('config', () => {
  it('pins ONE API version', () => {
    expect(SHOPIFY_API_VERSION).toMatch(/^\d{4}-(01|04|07|10)$/)
  })
  it('normalizes what an owner types to the anchored myshopify host', () => {
    expect(normalizeShopDomain('x71js0-1x')).toBe(SHOP)
    expect(normalizeShopDomain(' X71JS0-1X.myshopify.com ')).toBe(SHOP)
    expect(normalizeShopDomain('https://x71js0-1x.myshopify.com/admin/products')).toBe(SHOP)
    expect(normalizeShopDomain('admin.shopify.com/store/x71js0-1x/products')).toBe(SHOP)
    expect(normalizeShopDomain('x71js0-1x.myshopify.com.attacker.example')).toBeNull()
    expect(normalizeShopDomain('www.eddysjewelers.com')).toBeNull()
    expect(normalizeShopDomain('')).toBeNull()
  })
  it('needs every env var, server side', () => {
    expect(shopifyAppConfig({})).toBeNull()
    expect(shopifyAppConfig({ SHOPIFY_CLIENT_ID: 'a', SHOPIFY_CLIENT_SECRET: 'b', NEXT_PUBLIC_APP_URL: 'https://x.y/' })).toEqual({
      clientId: 'a',
      clientSecret: 'b',
      appUrl: 'https://x.y',
    })
  })
  it('counts a write scope as its read scope', () => {
    expect(missingScopes('write_products,write_inventory,read_locations,read_orders,write_publications')).toEqual([])
    expect(missingScopes('write_products,write_inventory,write_locations,read_orders,write_publications')).toEqual([])
    expect(missingScopes('write_products,read_orders')).toEqual(['write_inventory', 'read_locations', 'write_publications'])
  })
  it('names webhook topics the way the header does', () => {
    expect(topicHeaderOf('ORDERS_CREATE')).toBe('orders/create')
    expect(topicHeaderOf('APP_UNINSTALLED')).toBe('app/uninstalled')
  })
})

describe('authorize URL', () => {
  it('asks for an OFFLINE token (no grant_options) with the minimum scopes and our callback', () => {
    const u = new URL(authorizeUrl(CFG, SHOP, 'nonce123'))
    expect(u.origin).toBe(`https://${SHOP}`)
    expect(u.pathname).toBe('/admin/oauth/authorize')
    expect(u.searchParams.get('client_id')).toBe('cid_test')
    expect(u.searchParams.get('scope')).toBe('write_products,write_inventory,read_locations,read_orders,write_publications')
    expect(u.searchParams.get('redirect_uri')).toBe('https://app.example.com/api/channels/shopify/callback')
    expect(u.searchParams.get('state')).toBe('nonce123')
    expect(u.searchParams.has('grant_options[]')).toBe(false)
  })
  it('refuses a host that is not a myshopify store', () => {
    expect(() => authorizeUrl(CFG, 'evil.example.com', 'n')).toThrow('bad_shop')
  })
})

describe('callback HMAC', () => {
  it('signs every other parameter, sorted, & joined, hex', () => {
    const p = new URLSearchParams({ timestamp: '1', state: 's', shop: SHOP, code: 'c', hmac: 'x' })
    expect(queryHmacMessage(p)).toBe(`code=c&shop=${SHOP}&state=s&timestamp=1`)
    const want = createHmac('sha256', CFG.clientSecret).update(`code=c&shop=${SHOP}&state=s&timestamp=1`).digest('hex')
    expect(queryHmac(p, CFG.clientSecret)).toBe(want)
  })
  it('encodes spaces as %20, not +', () => {
    expect(queryHmacMessage(new URLSearchParams({ a: 'b c' }))).toBe('a=b%20c')
  })
  it('takes a good signature; refuses a changed parameter, another secret, a stale timestamp, a bad host', () => {
    const good = signed({ code: 'c', shop: SHOP, state: 's', timestamp: String(NOW_S) })
    expect(verifyShopifyQuery(good, CFG.clientSecret, NOW_S)).toEqual({ ok: true, shop: SHOP })
    const changed = new URLSearchParams(good)
    changed.set('code', 'other')
    expect(verifyShopifyQuery(changed, CFG.clientSecret, NOW_S)).toEqual({ ok: false, error: 'bad_hmac' })
    expect(verifyShopifyQuery(signed({ code: 'c', shop: SHOP, state: 's', timestamp: String(NOW_S) }, 'other'), CFG.clientSecret, NOW_S)).toEqual({
      ok: false,
      error: 'bad_hmac',
    })
    expect(verifyShopifyQuery(good, CFG.clientSecret, NOW_S + 3600)).toEqual({ ok: false, error: 'stale' })
    const evil = signed({ code: 'c', shop: `${SHOP}.attacker.example`, state: 's', timestamp: String(NOW_S) })
    expect(verifyShopifyQuery(evil, CFG.clientSecret, NOW_S)).toEqual({ ok: false, error: 'bad_shop' })
  })
})

describe('checkCallback', () => {
  const cookie = { nonce: 'nonce-abc', tenantId: 't1', shop: SHOP }
  const params = () => signed({ code: 'the-code', shop: SHOP, state: 'nonce-abc', timestamp: String(NOW_S), host: 'aG9zdA' })
  const base = { cookie, activeTenantId: 't1', secret: CFG.clientSecret, nowS: NOW_S }

  it('passes when state, hmac, shop, cookie and active shop all agree', () => {
    expect(checkCallback({ ...base, params: params() })).toEqual({ ok: true, shop: SHOP, code: 'the-code' })
  })
  it('refuses another state (CSRF)', () => {
    expect(checkCallback({ ...base, cookie: { ...cookie, nonce: 'other' }, params: params() })).toEqual({ ok: false, error: 'state_mismatch' })
  })
  it('refuses without the cookie', () => {
    expect(checkCallback({ ...base, cookie: null, params: params() })).toEqual({ ok: false, error: 'missing' })
  })
  it('refuses a store other than the one asked for', () => {
    expect(checkCallback({ ...base, cookie: { ...cookie, shop: 'other.myshopify.com' }, params: params() })).toEqual({
      ok: false,
      error: 'shop_mismatch',
    })
  })
  it('refuses when the person switched Sol shops in between', () => {
    expect(checkCallback({ ...base, activeTenantId: 't2', params: params() })).toEqual({ ok: false, error: 'tenant_mismatch' })
  })
  it('refuses a forged signature', () => {
    const p = params()
    p.set('hmac', '0'.repeat(64))
    expect(checkCallback({ ...base, params: p })).toEqual({ ok: false, error: 'bad_hmac' })
  })
  it('says denied when the owner did not approve', () => {
    expect(checkCallback({ ...base, params: new URLSearchParams({ error: 'access_denied' }) })).toEqual({ ok: false, error: 'denied' })
  })
  it('round-trips the state cookie', () => {
    expect(decodeStateCookie(encodeStateCookie(cookie))).toEqual(cookie)
    expect(decodeStateCookie('a|b')).toBeNull()
    expect(decodeStateCookie(undefined)).toBeNull()
  })
})

const TOKENS = {
  access_token: 'shpat_FAKE_access',
  scope: 'write_products,write_inventory,read_locations,read_orders,write_publications',
  expires_in: 3600,
  refresh_token: 'shprt_FAKE_refresh',
  refresh_token_expires_in: 7776000,
}

describe('token exchange', () => {
  it('posts JSON with expiring=1 to the shop and reads an expiring pair', async () => {
    const calls: Call[] = []
    const r = await exchangeCode(mockFetch(200, TOKENS, calls), CFG, SHOP, 'the-code', 1_000_000)
    expect(calls[0].url).toBe(`https://${SHOP}/admin/oauth/access_token`)
    expect(calls[0].method).toBe('POST')
    expect(calls[0].headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(calls[0].body!)).toEqual({ client_id: 'cid_test', client_secret: 'shh_test_secret', code: 'the-code', expiring: '1' })
    expect(r).toEqual({
      ok: true,
      tokens: {
        accessToken: 'shpat_FAKE_access',
        refreshToken: 'shprt_FAKE_refresh',
        scope: TOKENS.scope,
        expiresAtMs: 1_000_000 + 3_600_000,
        refreshExpiresAtMs: 1_000_000 + 7_776_000_000,
      },
    })
  })
  it('refuses a non-expiring token (no refresh token)', async () => {
    const r = await exchangeCode(mockFetch(200, { access_token: 'x', scope: 's' }), CFG, SHOP, 'c', 0)
    expect(r).toEqual({ ok: false, error: 'bad_token_answer', retryable: false })
  })
  it('never calls a host that is not a myshopify store', async () => {
    const calls: Call[] = []
    const r = await exchangeCode(mockFetch(200, TOKENS, calls), CFG, 'evil.example.com', 'c', 0)
    expect(r.ok).toBe(false)
    expect(calls).toHaveLength(0)
  })
})

describe('token refresh', () => {
  it('posts form-encoded grant_type=refresh_token and reads the NEW pair', async () => {
    const calls: Call[] = []
    const r = await refreshTokens(mockFetch(200, { ...TOKENS, refresh_token: 'shprt_FAKE_rotated' }, calls), CFG, SHOP, 'shprt_old', 0)
    expect(calls[0].headers['Content-Type']).toBe('application/x-www-form-urlencoded')
    expect(Object.fromEntries(new URLSearchParams(calls[0].body!))).toEqual({
      client_id: 'cid_test',
      client_secret: 'shh_test_secret',
      grant_type: 'refresh_token',
      refresh_token: 'shprt_old',
    })
    expect(r.ok && r.tokens.refreshToken).toBe('shprt_FAKE_rotated')
  })
  it('401 = the refresh token is dead (connect again)', async () => {
    expect(await refreshTokens(mockFetch(401, { error: 'invalid_request' }), CFG, SHOP, 'x', 0)).toEqual({
      ok: false,
      error: 'http_401',
      retryable: false,
      dead: true,
    })
  })
  it('5xx / no answer = try again with the same refresh token', async () => {
    expect(await refreshTokens(mockFetch(503, ''), CFG, SHOP, 'x', 0)).toMatchObject({ ok: false, retryable: true })
    const throwing: FetchLike = async () => {
      throw new Error('ECONNRESET')
    }
    expect(await refreshTokens(throwing, CFG, SHOP, 'x', 0)).toMatchObject({ ok: false, error: 'no_answer', retryable: true })
  })
  it('refreshes 5 minutes before the hour is up', () => {
    expect(needsRefresh(null, 0)).toBe(true)
    expect(needsRefresh(10 * 60_000, 0)).toBe(false)
    expect(needsRefresh(4 * 60_000, 0)).toBe(true)
  })
})
