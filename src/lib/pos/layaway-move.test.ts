import { describe, expect, it } from 'vitest'
import { defaultCancelFee, planLayawayMove } from './layaway-move'

describe('planLayawayMove', () => {
  it('moves what is paid less the fee', () => {
    expect(planLayawayMove({ paid: 300, fee: 20, targetBalance: 299.88 })).toEqual({ ok: true, fee: 20, moved: 280, refund: 0 })
  })

  it('moves only what the other layaway still owes; the rest is refunded', () => {
    expect(planLayawayMove({ paid: 150, fee: 0, targetBalance: 100 })).toEqual({ ok: true, fee: 0, moved: 100, refund: 50 })
  })

  it('no fee, no money: nothing to move', () => {
    expect(planLayawayMove({ paid: 0, fee: 0, targetBalance: 100 })).toEqual({ ok: true, fee: 0, moved: 0, refund: 0 })
  })

  it('a fee above what was paid, or below zero, is refused', () => {
    expect(planLayawayMove({ paid: 100, fee: 100.01, targetBalance: 50 })).toEqual({ ok: false, error: 'bad_fee' })
    expect(planLayawayMove({ paid: 100, fee: -1, targetBalance: 50 })).toEqual({ ok: false, error: 'bad_fee' })
  })

  it('works in whole cents', () => {
    const p = planLayawayMove({ paid: 0.3, fee: 0.1, targetBalance: 1 })
    expect(p).toEqual({ ok: true, fee: 0.1, moved: 0.2, refund: 0 })
  })
})

describe('defaultCancelFee', () => {
  it('is the terms percentage of what was paid', () => {
    expect(defaultCancelFee(300, 0.1)).toBe(30)
    expect(defaultCancelFee(333.33, 0.1)).toBe(33.33)
    expect(defaultCancelFee(300, 0)).toBe(0)
  })
})
