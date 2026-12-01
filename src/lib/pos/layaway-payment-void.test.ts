import { describe, expect, it } from 'vitest'
import { paymentVoidStates, type VoidablePaymentInput } from './layaway-payment-void'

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
