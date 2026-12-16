import { describe, expect, it } from 'vitest'
import {
  cardCentsOf,
  cardIdMissing,
  cardIdNeed,
  cardIdRefusalCode,
  limitsOf,
  overrideCovers,
  parseCardIdRefusal,
  shownCardAmount,
  type CardIdCustomer,
} from './card-id'

const full: CardIdCustomer = {
  id: '11111111-1111-1111-1111-111111111111',
  first_name: 'Ana',
  last_name: 'Diaz',
  phone: '8135550100',
  email: null,
  address1: '1 Main St',
  address2: null,
  city: 'Tampa',
  state: 'FL',
  zip: '33601',
  id_type: 'drivers_license',
  id_number: 'D123',
  id_state: 'FL',
  id_expiry: '2030-01-01',
}

describe('limitsOf', () => {
  it('off when empty, zero or unreadable; details needs the ID limit', () => {
    expect(limitsOf(null)).toEqual({ idCents: null, detailsCents: null })
    expect(limitsOf({ card_id_min_amount: '200.0000', card_details_min_amount: null })).toEqual({ idCents: 20000, detailsCents: null })
    expect(limitsOf({ card_id_min_amount: null, card_details_min_amount: 1000 })).toEqual({ idCents: null, detailsCents: null })
    expect(limitsOf({ card_id_min_amount: 0, card_details_min_amount: 1000 })).toEqual({ idCents: null, detailsCents: null })
    expect(limitsOf({ card_id_min_amount: 200, card_details_min_amount: '1000.00' })).toEqual({ idCents: 20000, detailsCents: 100000 })
  })
})

describe('cardIdNeed', () => {
  const l = { idCents: 20000, detailsCents: 100000 }
  it('counts from the limit itself, in cents', () => {
    expect(cardIdNeed(19999, l)).toBe('none')
    expect(cardIdNeed(20000, l)).toBe('id')
    expect(cardIdNeed(99999, l)).toBe('id')
    expect(cardIdNeed(100000, l)).toBe('details')
    expect(cardIdNeed(0, l)).toBe('none')
    expect(cardIdNeed(500000, { idCents: null, detailsCents: null })).toBe('none')
  })
})

describe('cardIdMissing', () => {
  it('no customer, missing or expired ID, and details', () => {
    expect(cardIdMissing('id', null, '2026-12-16')).toEqual(['customer'])
    expect(cardIdMissing('id', full, '2026-12-16')).toEqual([])
    expect(cardIdMissing('id', { ...full, id_number: ' ', id_expiry: null }, '2026-12-16')).toEqual(['id_number', 'id_expiry'])
    expect(cardIdMissing('id', { ...full, id_expiry: '2026-12-15' }, '2026-12-16')).toEqual(['id_expired'])
    expect(cardIdMissing('id', { ...full, id_expiry: '2026-12-16' }, '2026-12-16')).toEqual([])
    expect(cardIdMissing('id', { ...full, phone: null }, '2026-12-16')).toEqual([])
    expect(cardIdMissing('details', { ...full, phone: null, zip: '' }, '2026-12-16')).toEqual(['phone', 'address'])
    expect(cardIdMissing('none', null, '2026-12-16')).toEqual([])
  })
})

describe('cardCentsOf', () => {
  it('adds only card lines', () => {
    const lines = [
      { m: 'cash', a: '100' },
      { m: 'card', a: '150.10' },
      { m: 'card', a: 49.9 },
    ]
    expect(cardCentsOf(lines, (l) => l.m === 'card', (l) => l.a)).toBe(20000)
  })
})

describe('shownCardAmount', () => {
  const json = JSON.stringify([
    { method: 'cash', amount: 100 },
    { method: 'card', amount: '50' },
  ])
  it('card, split and reader shares', () => {
    expect(shownCardAmount({ total: 300, credit: 20, tender: 'cash' })).toBe(0)
    expect(shownCardAmount({ total: 300, credit: 20, tender: 'card' })).toBe(280)
    expect(shownCardAmount({ total: 300, credit: 0, tender: 'split', tendersJson: json })).toBe(50)
    // reader takes 300 - 150 = 150, plus the card machine's 50
    expect(shownCardAmount({ total: 300, credit: 0, tender: 'reader', tendersJson: json })).toBe(200)
    expect(shownCardAmount({ total: 300, credit: 10, tender: 'reader' })).toBe(290)
    expect(shownCardAmount({ total: 300, credit: 0, tender: 'reader', tendersJson: 'not json' })).toBe(300)
  })
})

describe('refusal code', () => {
  it('round trips', () => {
    const r = { kind: 'sale' as const, cents: 25000, customerId: null, missing: ['customer' as const], need: 'id' as const }
    expect(parseCardIdRefusal(cardIdRefusalCode(r))).toEqual(r)
    const d = { kind: 'loan' as const, cents: 120000, customerId: full.id, missing: ['phone' as const, 'address' as const], need: 'details' as const }
    expect(parseCardIdRefusal(cardIdRefusalCode(d))).toEqual(d)
    expect(parseCardIdRefusal('card_declined')).toBeNull()
    expect(parseCardIdRefusal('card_id_required|bogus|1|-||id')).toBeNull()
  })
})

describe('overrideCovers', () => {
  const now = Date.parse('2026-12-16T20:00:00Z')
  const o = { kind: 'sale', customer_id: null, card_amount: '300.0000', used_at: null, created_at: '2026-12-16T19:45:00Z' }
  it('same kind, same customer, up to the amount, 30 minutes, once', () => {
    expect(overrideCovers(o, { kind: 'sale', customerId: null, cents: 30000 }, now)).toBe(true)
    expect(overrideCovers(o, { kind: 'sale', customerId: null, cents: 30001 }, now)).toBe(false)
    expect(overrideCovers(o, { kind: 'layaway', customerId: null, cents: 100 }, now)).toBe(false)
    expect(overrideCovers(o, { kind: 'sale', customerId: full.id, cents: 100 }, now)).toBe(false)
    expect(overrideCovers({ ...o, used_at: '2026-12-16T19:50:00Z' }, { kind: 'sale', customerId: null, cents: 100 }, now)).toBe(false)
    expect(overrideCovers({ ...o, created_at: '2026-12-16T19:29:00Z' }, { kind: 'sale', customerId: null, cents: 100 }, now)).toBe(false)
  })
})
