import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { TEST_TOKEN_PREFIX, TOKEN_PREFIX, bearerToken, hashStorefrontToken, makeStorefrontToken } from './tokens'

describe('makeStorefrontToken', () => {
  it('makes sf_live_ + 43 base64url characters, its SHA-256 and its last 4', () => {
    const t = makeStorefrontToken()
    expect(t.token).toMatch(/^sf_live_[A-Za-z0-9_-]{43}$/)
    expect(t.hash).toBe(createHash('sha256').update(t.token).digest('hex'))
    expect(t.hint).toBe(t.token.slice(-4))
    expect(t.token.startsWith(TOKEN_PREFIX)).toBe(true)
  })
  it('never makes the same token twice', () => {
    expect(makeStorefrontToken().token).not.toBe(makeStorefrontToken().token)
  })
})

describe('hashStorefrontToken', () => {
  it('is the lowercase hex SHA-256 of the whole token', () => {
    expect(hashStorefrontToken('sf_live_x')).toMatch(/^[0-9a-f]{64}$/)
    expect(hashStorefrontToken('sf_live_x')).toBe(hashStorefrontToken('sf_live_x'))
    expect(hashStorefrontToken('sf_live_x')).not.toBe(hashStorefrontToken('sf_live_y'))
  })
})

describe('bearerToken', () => {
  const good = 'sf_live_' + 'a'.repeat(43)
  it('reads a well-formed Authorization header', () => {
    expect(bearerToken(`Bearer ${good}`)).toBe(good)
    expect(bearerToken(`bearer   ${good}`)).toBe(good)
  })
  it('refuses anything else', () => {
    expect(bearerToken(null)).toBeNull()
    expect(bearerToken('')).toBeNull()
    expect(bearerToken(good)).toBeNull()
    expect(bearerToken(`Basic ${good}`)).toBeNull()
    expect(bearerToken(`Bearer sf_prod_${'a'.repeat(43)}`)).toBeNull()
    expect(bearerToken(`Bearer ${good}x`)).toBeNull()
    expect(bearerToken(`Bearer ${good} extra`)).toBeNull()
  })
})

describe('sandbox tokens (patches/0267)', () => {
  it('makeStorefrontToken(\'test\') makes sf_test_ + 43 characters', () => {
    const t = makeStorefrontToken('test')
    expect(t.token).toMatch(/^sf_test_[A-Za-z0-9_-]{43}$/)
    expect(t.token.startsWith(TEST_TOKEN_PREFIX)).toBe(true)
    expect(t.hash).toBe(hashStorefrontToken(t.token))
  })
  it('bearerToken reads a test token too', () => {
    const good = 'sf_test_' + 'b'.repeat(43)
    expect(bearerToken(`Bearer ${good}`)).toBe(good)
  })
})
