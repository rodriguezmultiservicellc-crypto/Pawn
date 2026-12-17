import { describe, expect, it } from 'vitest'
import { bearerKey, contactApiBody, contactKeyMatches, hashContactKey, newContactKey, parseAddress } from './contact-api'
import { EMPTY_CONTACT } from './contact'

describe('parseAddress', () => {
  it('splits street, city, state and ZIP', () => {
    expect(parseAddress('3308 W. Columbus Dr., Tampa, FL, 33607')).toEqual({ line1: '3308 W. Columbus Dr.', city: 'Tampa', state: 'FL', postal: '33607' })
    expect(parseAddress('3308 W. Columbus Dr., Suite 2, Tampa, fl 33607-1234')).toEqual({ line1: '3308 W. Columbus Dr., Suite 2', city: 'Tampa', state: 'FL', postal: '33607-1234' })
  })
  it('keeps the whole text when it cannot tell the parts apart', () => {
    expect(parseAddress('Tampa, Florida')).toEqual({ line1: 'Tampa, Florida', city: null, state: null, postal: null })
    expect(parseAddress('  ')).toEqual({ line1: null, city: null, state: null, postal: null })
  })
})

describe('contactApiBody', () => {
  it('sends what Admin > Contact holds; blanks are null; hours are never Sol’s', () => {
    const body = contactApiBody(
      { ...EMPTY_CONTACT, company: 'Sol Jewelry Suite', phone: '(813) 296-2693', email: 'support@soljewelrysuite.com', address: '3308 W. Columbus Dr., Tampa, FL, 33607' },
      '2026-12-17T15:00:00Z',
    )
    expect(body).toMatchObject({
      company: 'Sol Jewelry Suite',
      phone: '(813) 296-2693',
      email: 'support@soljewelrysuite.com',
      address: { line1: '3308 W. Columbus Dr.', city: 'Tampa', state: 'FL', postal: '33607' },
      address_text: '3308 W. Columbus Dr., Tampa, FL, 33607',
      hours: null,
      whatsapp: null,
      website: null,
      updated_at: '2026-12-17T15:00:00Z',
    })
    expect(body.social).toEqual({ instagram: null, facebook: null, tiktok: null, youtube: null })
  })
})

describe('the key', () => {
  it('only its hash is kept, and only the right key matches', () => {
    const { key, hash, hint } = newContactKey()
    expect(key).toMatch(/^solc_[A-Za-z0-9_-]{43}$/)
    expect(hash).toBe(hashContactKey(key))
    expect(hint).toBe(key.slice(-4))
    expect(contactKeyMatches(key, hash)).toBe(true)
    expect(contactKeyMatches(newContactKey().key, hash)).toBe(false)
    expect(contactKeyMatches(key, null)).toBe(false)
    expect(contactKeyMatches(null, hash)).toBe(false)
    expect(contactKeyMatches(key, 'not-a-hash')).toBe(false)
  })
  it('reads a Bearer header strictly', () => {
    const { key } = newContactKey()
    expect(bearerKey(`Bearer ${key}`)).toBe(key)
    expect(bearerKey(`bearer ${key}`)).toBeNull()
    expect(bearerKey(`Bearer ${key}x`)).toBeNull()
    expect(bearerKey('Bearer sf_live_abc')).toBeNull()
    expect(bearerKey(null)).toBeNull()
  })
})
