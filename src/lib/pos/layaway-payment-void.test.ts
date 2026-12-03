import { describe, expect, it } from 'vitest'
import { paymentVoidStates, withoutVoidedLayawayPayments, type VoidablePaymentInput } from './layaway-payment-void'

const p = (id: string, amount: number, extra: Partial<VoidablePaymentInput> = {}): VoidablePaymentInput => ({
  id, amount, reverses_payment_id: null, legacy_ref: null, online: false, ...extra,
})

describe('layaway payment void', () => {
  it('lets a counter payment be voided once', () => {
    const s = paymentVoidStates([p('a', 1), p('b', 5), p('r', -5, { reverses_payment_id: 'b' })], true)
    expect(s.get('a')).toEqual({ voided: false, voidable: true })
    expect(s.get('b')).toEqual({ voided: true, voidable: false })
    expect(s.get('r')?.voidable).toBe(false)
  })

  it('never voids imported, online or refund rows, nor on a closed layaway', () => {
    const s = paymentVoidStates(
      [p('imp', 10, { legacy_ref: 'lightspeed:1:2:x:pay:1' }), p('web', 10, { online: true }), p('refund', -40)],
      true,
    )
    expect([...s.values()].every((v) => !v.voidable)).toBe(true)
    expect(paymentVoidStates([p('a', 1)], false).get('a')?.voidable).toBe(false)
  })
})

describe('withoutVoidedLayawayPayments', () => {
  const sale = [
    { amount: 5, method: 'card', occurred_at: '2026-12-03T18:54:30.123+00:00' },
    { amount: 5, method: 'card', occurred_at: '2026-12-03T18:55:22.000+00:00' },
    { amount: 110, method: 'cash', occurred_at: '2026-12-03T18:58:02.500+00:00' },
    { amount: 110, method: 'other', occurred_at: '2026-12-03T19:31:58.000+00:00' },
  ]
  const lay = [
    { id: 'a', amount: 5, payment_method: 'card', occurred_at: '2026-12-03T18:54:30.123Z', reverses_payment_id: null },
    { id: 'b', amount: 5, payment_method: 'card', occurred_at: '2026-12-03T18:55:22Z', reverses_payment_id: null },
    { id: 'c', amount: 110, payment_method: 'cash', occurred_at: '2026-12-03T18:58:02.5Z', reverses_payment_id: null },
    { id: 'v', amount: -110, payment_method: 'cash', occurred_at: '2026-12-03T19:31:26Z', reverses_payment_id: 'c' },
    { id: 'd', amount: 110, payment_method: 'other', occurred_at: '2026-12-03T19:31:58Z', reverses_payment_id: null },
  ]
  it("drops the sale's copy of a voided payment (L-000081)", () => {
    const out = withoutVoidedLayawayPayments(sale, lay)
    expect(out.map((p) => `${p.method} ${p.amount}`)).toEqual(['card 5', 'card 5', 'other 110'])
    expect(out.reduce((s, p) => s + p.amount, 0)).toBe(120)
  })
  it('drops only one of two identical rows', () => {
    const twin = [sale[2], sale[2]]
    expect(withoutVoidedLayawayPayments(twin, lay)).toHaveLength(1)
  })
  it('nothing voided: unchanged', () => {
    expect(withoutVoidedLayawayPayments(sale, lay.filter((p) => p.id !== 'v'))).toHaveLength(4)
  })
})
