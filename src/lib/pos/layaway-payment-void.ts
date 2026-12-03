/**
 * Which layaway payments may be voided (patches/0164). Pure; the database
 * function layaway_payment_void() refuses the same cases — this only keeps
 * the Void button off where it would be refused.
 *
 * A payment is voided by a NEGATIVE row that carries reverses_payment_id.
 * Not voidable: a reversal (or a cancellation refund — any negative row), a
 * payment already voided, an imported (Lightspeed) payment, an online
 * payment (refund it in Stripe), money MOVED from another layaway
 * (patches/0193: never voided — the move cancelled that layaway), or anything on a layaway that is no longer
 * active. Needs 'pos.layaway_void_payment' (patches/0191).
 */

export type VoidablePaymentInput = {
  id: string
  amount: number
  reverses_payment_id: string | null
  legacy_ref: string | null
  online: boolean
  /** payment_method 'layaway_credit' (patches/0193). */
  moved?: boolean
}

export type PaymentVoidState = {
  /** Another row reverses this one. */
  voided: boolean
  /** The Void button may show. */
  voidable: boolean
}

export function paymentVoidStates(
  payments: ReadonlyArray<VoidablePaymentInput>,
  layawayActive: boolean,
): Map<string, PaymentVoidState> {
  const reversed = new Set(payments.map((p) => p.reverses_payment_id).filter((x): x is string => !!x))
  const out = new Map<string, PaymentVoidState>()
  for (const p of payments) {
    const voided = reversed.has(p.id)
    out.set(p.id, {
      voided,
      voidable:
        layawayActive && !voided && p.amount > 0 && p.reverses_payment_id == null && p.legacy_ref == null && !p.online && !p.moved,
    })
  }
  return out
}
