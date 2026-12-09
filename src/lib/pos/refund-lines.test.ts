import { describe, expect, it } from 'vitest'
import { checkRefundLines, refundLeft, refundOn, singleRefund, splitWithCard, withCardRefunded } from './refund-lines'

describe('checkRefundLines', () => {
  it('accepts the Lightspeed layaway split: $143.50 card + $50 other', () => {
    const r = checkRefundLines([{ method: 'card', amount: 143.5 }, { method: 'other', amount: 50 }], 193.5)
    expect(r).toEqual({ ok: true, lines: [{ method: 'card', amount: 143.5 }, { method: 'other', amount: 50 }] })
  })
  it('refuses lines that do not add up to the refund', () => {
    expect(checkRefundLines([{ method: 'card', amount: 143.5 }], 193.5)).toEqual({ ok: false, error: 'refund_lines_sum' })
  })
  it('refuses the same way twice, an unknown way, 0, fractions of a cent', () => {
    expect(checkRefundLines([{ method: 'cash', amount: 1 }, { method: 'cash', amount: 1 }], 2).ok).toBe(false)
    expect(checkRefundLines([{ method: 'layaway_credit', amount: 2 }], 2).ok).toBe(false)
    expect(checkRefundLines([{ method: 'cash', amount: 0 }, { method: 'card', amount: 2 }], 2).ok).toBe(false)
    expect(checkRefundLines([{ method: 'cash', amount: 1.005 }], 1.005).ok).toBe(false)
    expect(checkRefundLines([], 0).ok).toBe(false)
    expect(checkRefundLines('cash', 2).ok).toBe(false)
  })
  it('adds cents exactly (0.1 + 0.2)', () => {
    expect(checkRefundLines([{ method: 'cash', amount: 0.1 }, { method: 'check', amount: 0.2 }], 0.3).ok).toBe(true)
  })
})

describe('splitWithCard', () => {
  it('puts what Stripe can give back on the card and the rest the other way', () => {
    expect(splitWithCard(193.5, 143.5)).toEqual([{ method: 'card', amount: 143.5 }, { method: 'cash', amount: 50 }])
    expect(splitWithCard(193.5, 143.5, 'other')).toEqual([{ method: 'card', amount: 143.5 }, { method: 'other', amount: 50 }])
  })
  it('nothing on the card when Stripe has nothing; all of it when it has enough', () => {
    expect(splitWithCard(20, 0)).toEqual([{ method: 'cash', amount: 20 }])
    expect(splitWithCard(20, 50)).toEqual([{ method: 'card', amount: 20 }])
  })
})

describe('helpers', () => {
  it('singleRefund / refundLeft / refundOn', () => {
    expect(singleRefund('cash', 10)).toEqual([{ method: 'cash', amount: 10 }])
    expect(singleRefund('cash', 0)).toEqual([])
    expect(refundLeft(193.5, [143.5, 20])).toBe(30)
    expect(refundLeft(10, [11])).toBe(-1)
    expect(refundOn([{ method: 'card', amount: 5 }], 'card')).toBe(5)
    expect(refundOn([{ method: 'card', amount: 5 }], 'cash')).toBe(0)
  })
  it('withCardRefunded keeps what Stripe really refunded', () => {
    expect(withCardRefunded([{ method: 'card', amount: 100 }, { method: 'cash', amount: 10 }], 60)).toEqual([
      { method: 'card', amount: 60 },
      { method: 'cash', amount: 10 },
    ])
    expect(withCardRefunded([{ method: 'card', amount: 100 }, { method: 'cash', amount: 10 }], 0)).toEqual([{ method: 'cash', amount: 10 }])
  })
})
