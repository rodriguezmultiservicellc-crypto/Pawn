import { describe, expect, it } from 'vitest'
import { DEFAULT_RESERVE_UNITS, GUARD_PART_COST_UNITS, guardSpent, guardVerdict, parseHold } from './twilio-guard'

describe('guardVerdict', () => {
  it('fits only what stays above the reserve', () => {
    // $30 balance, $20 reserve → $10 of room; 1-part texts at $0.015 → 666
    expect(guardVerdict(300_000, DEFAULT_RESERVE_UNITS, 0, 1)).toEqual({ ok: true, maxTexts: 666 })
  })
  it('budgets for the longest text waiting (the Luna Azul 5-part case)', () => {
    expect(guardVerdict(300_000, DEFAULT_RESERVE_UNITS, 0, 5)).toEqual({ ok: true, maxTexts: 133 })
  })
  it('counts what this run already sent', () => {
    expect(guardVerdict(300_000, DEFAULT_RESERVE_UNITS, guardSpent(600), 1)).toEqual({ ok: true, maxTexts: 66 })
  })
  it('holds at or under the reserve', () => {
    expect(guardVerdict(200_000, DEFAULT_RESERVE_UNITS, 0, 1)).toEqual({ ok: false, reason: 'balance_low' })
    expect(guardVerdict(200_000 + GUARD_PART_COST_UNITS - 1, DEFAULT_RESERVE_UNITS, 0, 1)).toEqual({ ok: false, reason: 'balance_low' })
    expect(guardVerdict(-50_000, DEFAULT_RESERVE_UNITS, 0, 1)).toEqual({ ok: false, reason: 'balance_low' })
  })
  it('holds when the balance cannot be read — never sends blind', () => {
    expect(guardVerdict(null, DEFAULT_RESERVE_UNITS, 0, 1)).toEqual({ ok: false, reason: 'balance_unknown' })
    expect(guardVerdict(Number.NaN, DEFAULT_RESERVE_UNITS, 0, 1)).toEqual({ ok: false, reason: 'balance_unknown' })
  })
  it('a reserve of 0 still keeps the cost of the texts', () => {
    expect(guardVerdict(1_500, 0, 0, 1)).toEqual({ ok: true, maxTexts: 10 })
  })
})

describe('parseHold', () => {
  it('reads a stored hold', () => {
    expect(parseHold({ since: '2026-12-18T10:00:00Z', reason: 'balance_low', balance_units: 190_000, notified_at: null })).toEqual({
      since: '2026-12-18T10:00:00Z',
      reason: 'balance_low',
      balanceUnits: 190_000,
      notifiedAt: null,
    })
  })
  it('anything else is no hold', () => {
    expect(parseHold(null)).toBeNull()
    expect(parseHold({})).toBeNull()
    expect(parseHold({ since: 'x', reason: 'other' })).toBeNull()
  })
})
