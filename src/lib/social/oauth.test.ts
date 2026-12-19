import { describe, expect, it } from 'vitest'
import { metaAppConfig } from './config'
import { readPendingAccounts, socialErrorOf, socialTokenKind } from './channels'
import { authorizeUrl, checkCallback, checkPlatformCallback, decodeStateCookie, encodeStateCookie, graphFailure, readAccounts, readProfile, readToken, redirectUri, tokenUrl } from './oauth'

const cfg = { appId: '1234567890', appSecret: 'shh', igConfigId: '9876543210', appUrl: 'https://app.example.com' }
const T = '9ada0b10-2166-4c97-8c41-cafed63ae232'

describe('metaAppConfig', () => {
  const env = { META_APP_ID: '1234567890', META_APP_SECRET: 's', META_IG_CONFIG_ID: '9876543210', NEXT_PUBLIC_APP_URL: 'https://app.example.com/' }
  it('needs all three and an https address', () => {
    expect(metaAppConfig(env)).toEqual({ appId: '1234567890', appSecret: 's', igConfigId: '9876543210', appUrl: 'https://app.example.com' })
    expect(metaAppConfig({ ...env, META_IG_CONFIG_ID: '' })).toBeNull()
    expect(metaAppConfig({ ...env, META_APP_ID: 'abc' })).toBeNull()
    expect(metaAppConfig({ ...env, NEXT_PUBLIC_APP_URL: 'http://evil.example.com' })).toBeNull()
    expect(metaAppConfig({ ...env, NEXT_PUBLIC_APP_URL: 'http://localhost:3060' })).not.toBeNull()
  })
})

describe('urls', () => {
  it('authorize: Meta app id, the configuration, no scope', () => {
    const u = new URL(authorizeUrl(cfg, 'nonce-nonce-nonce-1'))
    expect(u.origin + u.pathname).toBe('https://www.facebook.com/dialog/oauth')
    expect(u.searchParams.get('client_id')).toBe('1234567890')
    expect(u.searchParams.get('config_id')).toBe('9876543210')
    expect(u.searchParams.get('redirect_uri')).toBe('https://app.example.com/api/social/instagram/callback')
    expect(u.searchParams.get('response_type')).toBe('code')
    expect(u.searchParams.get('state')).toBe('nonce-nonce-nonce-1')
    expect(u.searchParams.has('scope')).toBe(false)
  })
  it('token: the pinned Graph version, with the same redirect', () => {
    const u = new URL(tokenUrl(cfg, 'the-code'))
    expect(u.origin + u.pathname).toBe('https://graph.facebook.com/v27.0/oauth/access_token')
    expect(u.searchParams.get('client_secret')).toBe('shh')
    expect(u.searchParams.get('code')).toBe('the-code')
    expect(u.searchParams.get('redirect_uri')).toBe(redirectUri(cfg))
  })
})

describe('state cookie + callback', () => {
  const nonce = 'n'.repeat(32)
  const cookie = decodeStateCookie(encodeStateCookie({ nonce, tenantId: T }))
  const q = (o: Record<string, string>) => new URLSearchParams(o)
  it('round-trips and refuses junk', () => {
    expect(cookie).toEqual({ nonce, tenantId: T })
    expect(decodeStateCookie('not-base64-json')).toBeNull()
    expect(decodeStateCookie(encodeStateCookie({ nonce: 'short', tenantId: T }))).toBeNull()
    expect(decodeStateCookie(null)).toBeNull()
  })
  it('accepts only the same state, store and a code', () => {
    expect(checkCallback({ params: q({ state: nonce, code: 'abc' }), cookie, activeTenantId: T })).toEqual({ ok: true, code: 'abc' })
    expect(checkCallback({ params: q({ state: 'x'.repeat(32), code: 'abc' }), cookie, activeTenantId: T })).toEqual({ ok: false, error: 'bad_state' })
    expect(checkCallback({ params: q({ code: 'abc' }), cookie, activeTenantId: T })).toEqual({ ok: false, error: 'bad_state' })
    expect(checkCallback({ params: q({ state: nonce, code: 'abc' }), cookie: null, activeTenantId: T })).toEqual({ ok: false, error: 'bad_state' })
    expect(checkCallback({ params: q({ state: nonce, code: 'abc' }), cookie, activeTenantId: 'f5240d88-2472-4c9a-9073-83df4df857c9' })).toEqual({ ok: false, error: 'store_changed' })
    expect(checkCallback({ params: q({ state: nonce }), cookie, activeTenantId: T })).toEqual({ ok: false, error: 'missing' })
    expect(checkCallback({ params: q({ error: 'access_denied', state: nonce }), cookie, activeTenantId: T })).toEqual({ ok: false, error: 'denied' })
  })
  it('a sign-in started on Admin is Sol\'s own, never a store\'s — and the other way round', () => {
    const admin = decodeStateCookie(encodeStateCookie({ nonce, platform: true }))
    expect(admin).toEqual({ nonce, platform: true })
    expect(checkPlatformCallback({ params: q({ state: nonce, code: 'abc' }), cookie: admin })).toEqual({ ok: true, code: 'abc' })
    expect(checkPlatformCallback({ params: q({ state: 'x'.repeat(32), code: 'abc' }), cookie: admin })).toEqual({ ok: false, error: 'bad_state' })
    expect(checkPlatformCallback({ params: q({ state: nonce }), cookie: admin })).toEqual({ ok: false, error: 'missing' })
    expect(checkPlatformCallback({ params: q({ error: 'access_denied' }), cookie: admin })).toEqual({ ok: false, error: 'denied' })
    // A store's cookie cannot connect an account to Sol, nor Admin's to a store.
    expect(checkPlatformCallback({ params: q({ state: nonce, code: 'abc' }), cookie })).toEqual({ ok: false, error: 'bad_state' })
    expect(checkCallback({ params: q({ state: nonce, code: 'abc' }), cookie: admin, activeTenantId: T })).toEqual({ ok: false, error: 'bad_state' })
    // A cookie that says both is junk.
    expect(decodeStateCookie(Buffer.from(JSON.stringify({ nonce, platform: true, tenantId: T })).toString('base64url'))).toBeNull()
  })
})

describe('reading Meta', () => {
  it('token: with and without an expiry', () => {
    const tok = 'E'.repeat(60)
    expect(readToken({ access_token: tok }, 0)).toEqual({ ok: true, accessToken: tok, expiresAt: null })
    expect(readToken({ access_token: tok, expires_in: 3600 }, 0)).toEqual({ ok: true, accessToken: tok, expiresAt: '1970-01-01T01:00:00.000Z' })
    expect(readToken({ error: { code: 100 } }, 0)).toEqual({ ok: false })
    expect(readToken(null, 0)).toEqual({ ok: false })
  })
  it('accounts: well-formed ones only, no repeats', () => {
    expect(readAccounts({ data: [{ id: '178', username: 'eddys' }, { id: '178', username: 'eddys' }, { id: 'x', username: 'bad' }, { id: 9, username: ' nine ' }] })).toEqual([
      { id: '178', username: 'eddys' },
      { id: '9', username: 'nine' },
    ])
    expect(readAccounts({})).toEqual([])
  })
  it('profile: a username, and only an https picture', () => {
    expect(readProfile({ username: 'eddys', profile_picture_url: 'https://cdn.example/p.jpg' })).toEqual({ username: 'eddys', pictureUrl: 'https://cdn.example/p.jpg' })
    expect(readProfile({ username: 'eddys', profile_picture_url: 'javascript:alert(1)' })).toEqual({ username: 'eddys', pictureUrl: null })
    expect(readProfile({})).toBeNull()
  })
  it('a refused token is auth; a server error is never auth', () => {
    expect(graphFailure(400, { error: { code: 190, type: 'OAuthException' } })).toBe('auth')
    expect(graphFailure(401, null)).toBe('auth')
    expect(graphFailure(500, { error: { code: 2 } })).toBe('transient')
    expect(graphFailure(400, { error: { code: 4 } })).toBe('transient')
    expect(graphFailure(0, null)).toBe('transient')
    expect(graphFailure(400, { error: { code: 100 } })).toBe('refused')
  })
})

describe('channels', () => {
  it('pending accounts are never trusted raw', () => {
    expect(readPendingAccounts([{ id: '12', username: 'a' }, { id: '<x>', username: 'b' }, 'junk', null])).toEqual([{ id: '12', username: 'a' }])
    expect(readPendingAccounts('nope')).toEqual([])
  })
  it('token kind and error codes', () => {
    expect(socialTokenKind('abc')).toBe('social_token:abc')
    expect(socialErrorOf('account_taken')).toBe('account_taken')
    expect(socialErrorOf('<script>')).toBe('generic')
  })
})
