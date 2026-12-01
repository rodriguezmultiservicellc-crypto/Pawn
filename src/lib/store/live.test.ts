import { describe, expect, it } from 'vitest'
import { liveHoldError, liveHoldSchema, normalizeHandle, orderBuyerLabel } from './live'

describe('normalizeHandle', () => {
  it('drops the @, trims and lower-cases', () => {
    expect(normalizeHandle('  @Some.Buyer_1 ')).toBe('some.buyer_1')
    expect(normalizeHandle('@@abc')).toBe('abc')
  })
  it('refuses what TikTok would not allow (same rule as live_order_hold)', () => {
    expect(normalizeHandle('a')).toBeNull()
    expect(normalizeHandle('has space')).toBeNull()
    expect(normalizeHandle('dash-name')).toBeNull()
    expect(normalizeHandle('x'.repeat(25))).toBeNull()
    expect(normalizeHandle('')).toBeNull()
  })
})

describe('liveHoldSchema', () => {
  const itemId = '4bc74380-f9c4-436b-b17a-4086a53356b7'
  it('empty price = the tag price (null)', () => {
    expect(liveHoldSchema.parse({ itemId, handle: '@Buyer', price: '' })).toEqual({ itemId, handle: 'buyer', price: null })
  })
  it('keeps a typed price to the cent', () => {
    expect(liveHoldSchema.parse({ itemId, handle: 'buyer', price: '850.555' }).price).toBe(850.56)
  })
  it('refuses a bad username, a zero price and a bad id', () => {
    expect(liveHoldSchema.safeParse({ itemId, handle: '@x', price: '' }).success).toBe(false)
    expect(liveHoldSchema.safeParse({ itemId, handle: 'buyer', price: '0' }).success).toBe(false)
    expect(liveHoldSchema.safeParse({ itemId: 'nope', handle: 'buyer', price: '' }).success).toBe(false)
  })
})

describe('liveHoldError', () => {
  it('maps the database refusals', () => {
    expect(liveHoldError('item_unavailable')).toBe('item_unavailable')
    expect(liveHoldError('P0001: consignment_below_floor_price')).toBe('consignment_below_floor_price')
    expect(liveHoldError('something else')).toBe('generic')
    expect(liveHoldError(null)).toBe('generic')
  })
})

describe('orderBuyerLabel', () => {
  it('name first, then @handle', () => {
    expect(orderBuyerLabel('Ana Diaz', 'ana.d')).toBe('Ana Diaz')
    expect(orderBuyerLabel(null, 'ana.d')).toBe('@ana.d')
    expect(orderBuyerLabel(null, null)).toBe('—')
  })
})
