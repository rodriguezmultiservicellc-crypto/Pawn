import { describe, expect, it } from 'vitest'
import { chargeBalance, chargeState, pairLines, partnerCanReceive, partnerErrorCode, partnerStatusOf } from './partners'

describe('partner status', () => {
  it('reads only known values', () => {
    expect(partnerStatusOf('ready')).toBe('ready')
    expect(partnerStatusOf('nope')).toBeNull()
    expect(partnerStatusOf(null)).toBeNull()
  })
  it('receives a Sol job only once shipped back or cancelled; an outside one any time', () => {
    expect(partnerCanReceive(null)).toBe(true)
    expect(partnerCanReceive('shipped_back')).toBe(true)
    expect(partnerCanReceive('cancelled')).toBe(true)
    expect(partnerCanReceive('ready')).toBe(false)
    expect(partnerCanReceive('in_work')).toBe(false)
  })
})

describe('partnerErrorCode', () => {
  it('maps known refusals and hides the rest', () => {
    expect(partnerErrorCode('repair_partner_paused')).toBe('repair_partner_paused')
    expect(partnerErrorCode('duplicate key value violates…')).toBe('failed')
    expect(partnerErrorCode(undefined)).toBe('failed')
  })
})

describe('charges', () => {
  it('is paid when nothing is left, in cents', () => {
    expect(chargeState(0.3, 0.1 + 0.2, '2026-12-01', '2026-12-19')).toBe('paid')
    expect(chargeState(50, 20, '2026-12-19', '2026-12-19')).toBe('open')
    expect(chargeState(50, 20, '2026-12-18', '2026-12-19')).toBe('overdue')
  })
  it('balance never goes below zero', () => {
    expect(chargeBalance(50, 20.1)).toBe(29.9)
    expect(chargeBalance(50, 60)).toBe(0)
  })
})

describe('pairLines', () => {
  it('pairs by item order, whatever the numbers', () => {
    const pairs = pairLines(
      [{ lineIndex: 4, id: 'a4' }, { lineIndex: 2, id: 'a2' }],
      [{ lineIndex: 2, id: 'b2' }, { lineIndex: 1, id: 'b1' }],
    )
    expect(pairs.map((p) => [p.from.id, p.to.id])).toEqual([
      ['a2', 'b1'],
      ['a4', 'b2'],
    ])
  })
})
