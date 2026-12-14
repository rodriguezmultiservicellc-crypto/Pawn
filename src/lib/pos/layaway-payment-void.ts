/**
 * Which layaway payments may be voided (patches/0164). Pure; the database
 * function layaway_payment_void() refuses the same cases — this only keeps
 * the Void button off where it would be refused.
 *
 * A payment is voided by a NEGATIVE row that carries reverses_payment_id.
 * Not voidable: a reversal (or a cancellation refund — any negative row), a
 * payment already voided, an imported (Lightspeed) payment, an online
 * payment (a Checkout session: refund it in Stripe — a card-READER payment
 * is not online and IS voidable, its card refunded by the void,
 * patches/0239), money MOVED from another layaway
 * (patches/0193: never voided — the move cancelled that layaway), or anything
 * on a CANCELLED layaway. A paid-off (completed) layaway is voidable: the void
 * reopens it (patches/0205) — the caller passes `layawayActive` true for it.
 * Needs 'pos.layaway_void_payment' (patches/0191).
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

/**
 * A layaway payment is written TWICE in the same moment: on the layaway
 * (layaway_payments) and on its sale (sale_payments, patches/0076). A void
 * reverses only the layaway's copy (patches/0164), so anything that lists the
 * SALE's payments (the receipt) must leave out the sale row of a voided
 * payment. Its twin is the sale row with the same moment, amount and type;
 * each voided payment takes away ONE such row.
 */
export function withoutVoidedLayawayPayments<T extends { amount: number; method: string; occurred_at: string }>(
  salePayments: ReadonlyArray<T>,
  layawayPayments: ReadonlyArray<{
    id: string
    amount: number
    payment_method: string
    occurred_at: string
    reverses_payment_id: string | null
  }>,
): T[] {
  const reversed = new Set(layawayPayments.map((p) => p.reverses_payment_id).filter((x): x is string => !!x))
  const key = (at: string, amount: number, method: string) =>
    `${Number.isFinite(Date.parse(at)) ? Date.parse(at) : at}|${Math.round(amount * 100)}|${method}`
  const toDrop = new Map<string, number>()
  for (const p of layawayPayments) {
    if (!reversed.has(p.id)) continue
    const k = key(p.occurred_at, p.amount, p.payment_method)
    toDrop.set(k, (toDrop.get(k) ?? 0) + 1)
  }
  if (toDrop.size === 0) return [...salePayments]
  return salePayments.filter((s) => {
    const k = key(s.occurred_at, s.amount, s.method)
    const n = toDrop.get(k) ?? 0
    if (n === 0) return true
    toDrop.set(k, n - 1)
    return false
  })
}
