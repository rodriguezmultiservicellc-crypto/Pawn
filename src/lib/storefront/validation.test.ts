import { describe, expect, it } from 'vitest'
import {
  IDEMPOTENCY_KEY_RE,
  STOREFRONT_LIMITS,
  canonicalJson,
  firstIssueField,
  itemsQuerySchema,
  requestFingerprint,
  storefrontCheckoutSchema,
  storefrontQuoteSchema,
  uniqueSkus,
} from './validation'

const checkout = {
  skus: ['INV-1'],
  contact: { name: 'Ana Diaz', email: 'ANA@Example.com', phone: '+18135550100' },
  language: 'es',
  fulfillment: 'pickup',
  payment: 'card',
  return_url: 'https://eddysjewelers.com/order/{token}',
}

describe('limits', () => {
  it('are the contract numbers', () => {
    expect(STOREFRONT_LIMITS).toMatchObject({ read: 600, write: 30, itemsDefault: 50, itemsMax: 200, skusMax: 10 })
  })
})

describe('itemsQuerySchema', () => {
  it('takes the contract filters and defaults the limit', () => {
    const v = itemsQuerySchema.parse({ category: 'ring', metal: 'gold', q: '14k', min_price: '100', max_price: '2500.50', updated_since: '2026-12-15T14:03:11.204Z' })
    expect(v.limit).toBe(50)
    expect(v.category).toBe('ring')
  })
  it('refuses a bad category, a limit over 200, a float-looking price, a date without time', () => {
    expect(itemsQuerySchema.safeParse({ category: 'boat' }).success).toBe(false)
    expect(itemsQuerySchema.safeParse({ limit: '201' }).success).toBe(false)
    expect(itemsQuerySchema.safeParse({ min_price: '1e3' }).success).toBe(false)
    expect(itemsQuerySchema.safeParse({ updated_since: '2026-12-15' }).success).toBe(false)
  })
  it('ignores an unknown parameter — `lang` included (pieces have no Spanish text)', () => {
    const v = itemsQuerySchema.safeParse({ lang: 'es', foo: 'bar' })
    expect(v.success).toBe(true)
    expect(v.data).toEqual({ limit: 50 })
    expect(itemsQuerySchema.safeParse({ lang: 'fr' }).success).toBe(true)
    expect(Object.keys(itemsQuerySchema.shape)).not.toContain('lang')
  })
})

describe('storefrontQuoteSchema', () => {
  it('needs ship_to when shipping', () => {
    expect(storefrontQuoteSchema.safeParse({ skus: ['A'], fulfillment: 'ship' }).success).toBe(false)
    expect(storefrontQuoteSchema.safeParse({ skus: ['A'], fulfillment: 'ship', ship_to: { state: 'fl', postal: '33602' } }).success).toBe(true)
    expect(storefrontQuoteSchema.safeParse({ skus: ['A'], fulfillment: 'pickup' }).success).toBe(true)
  })
})

describe('storefrontCheckoutSchema', () => {
  it('cleans the contact', () => {
    const v = storefrontCheckoutSchema.parse(checkout)
    expect(v.contact.email).toBe('ana@example.com')
    expect(v.language).toBe('es')
  })
  it('needs an address when shipping and says which field', () => {
    const r = storefrontCheckoutSchema.safeParse({ ...checkout, fulfillment: 'ship' })
    expect(r.success).toBe(false)
    if (!r.success) expect(firstIssueField(r.error)).toBe('address')
  })
  it('refuses an unknown payment', () => {
    expect(storefrontCheckoutSchema.safeParse({ ...checkout, payment: 'cash' }).success).toBe(false)
  })
})

describe('uniqueSkus', () => {
  it('trims and drops repeats, keeping the first order', () => {
    expect(uniqueSkus([' A ', 'B', 'A'])).toEqual(['A', 'B'])
  })
})

describe('fingerprint', () => {
  it('does not depend on key order', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: null, c: 'x' }] })).toBe('{"a":[2,{"c":"x","d":null}],"b":1}')
    expect(requestFingerprint({ a: 1, b: 2 })).toBe(requestFingerprint({ b: 2, a: 1 }))
    expect(requestFingerprint({ a: 1 })).not.toBe(requestFingerprint({ a: 2 }))
    expect(requestFingerprint({ a: 1 })).toMatch(/^[0-9a-f]{64}$/)
  })
  it('leaves undefined keys out, like JSON', () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}')
  })
})

describe('IDEMPOTENCY_KEY_RE', () => {
  it('takes a UUID, refuses short or odd keys', () => {
    expect(IDEMPOTENCY_KEY_RE.test('3f2c9c8e-6f1b-4c49-9a55-1d2f0c2b7e10')).toBe(true)
    expect(IDEMPOTENCY_KEY_RE.test('short')).toBe(false)
    expect(IDEMPOTENCY_KEY_RE.test('has space in it')).toBe(false)
  })
})
