/**
 * Cash handed over at the counter → what is applied and the change (Eddy,
 * 2026-12-02: a customer gave $440.00 on a $437.50 layaway balance and the
 * screen would not figure out the change). Whole cents, so $437.50 from
 * $440.00 is exactly $2.50.
 *
 * Change is counter information only: the payment books the APPLIED amount,
 * so drawer cash (loadDrawerCash, rule 24) is the money kept, never the
 * money handed over.
 */

/** Whole cents of a typed money amount; NaN when it is blank or not money. */
export function moneyCents(input: string): number {
  const s = input.trim().replace(/[$,\s]/g, '')
  if (s === '' || s === '.' || !/^\d*(\.\d{0,2})?$/.test(s)) return NaN
  return Math.round(Number(s) * 100)
}

/**
 * What a cash payment applies when the clerk has not set an amount: the cash
 * received, never more than what is owed.
 */
export function cashApplied(receivedCents: number, owedCents: number): number {
  if (!Number.isFinite(receivedCents) || receivedCents <= 0) return 0
  return Math.min(receivedCents, Math.max(0, owedCents))
}

/** Change to hand back, or how much the cash falls short of the payment. */
export function cashChange(receivedCents: number, paymentCents: number): { changeCents: number; shortCents: number } {
  if (!Number.isFinite(receivedCents) || !Number.isFinite(paymentCents)) return { changeCents: 0, shortCents: 0 }
  const d = receivedCents - paymentCents
  return d >= 0 ? { changeCents: d, shortCents: 0 } : { changeCents: 0, shortCents: -d }
}
