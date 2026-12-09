import { describe, expect, it } from 'vitest'
import { undoPlan } from './return-undo'

const split = [{ method: 'card', amount: 140 }, { method: 'cash', amount: 53.5 }]

describe('undoPlan (matches return_undo, patches/0212)', () => {
  it('R-000001: card sent at once before 0212 + cash -> both collected again', () => {
    expect(undoPlan(split, null)).toEqual({
      cardCanceled: 0,
      credit: 0,
      collect: 193.5,
      collectLines: [{ method: 'card', amount: 140 }, { method: 'cash', amount: 53.5 }],
      busy: false,
    })
  })
  it('a card refund still waiting for tonight is canceled; only the cash comes back', () => {
    const p = undoPlan(split, { status: 'scheduled', amount: 140, refunded: 0 })
    expect(p).toMatchObject({ cardCanceled: 140, collect: 53.5, collectLines: [{ method: 'cash', amount: 53.5 }] })
  })
  it('a failed card refund: what Stripe refunded is collected, the rest canceled', () => {
    const p = undoPlan(split, { status: 'failed', amount: 140, refunded: 100 })
    expect(p).toMatchObject({ cardCanceled: 40, collect: 153.5 })
  })
  it('store credit is taken back, not collected', () => {
    const p = undoPlan([{ method: 'store_credit', amount: 30 }], null)
    expect(p).toMatchObject({ credit: 30, collect: 0, collectLines: [] })
  })
  it('a card refund being sent right now is busy', () => {
    expect(undoPlan(split, { status: 'sending', amount: 140, refunded: 0 }).busy).toBe(true)
  })
})
