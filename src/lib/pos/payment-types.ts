/**
 * The shop's payment types (Eddy, 2026-12-04: "more tender types" — the shop
 * makes its own list, Zelle / Cash App / Venmo come with it). Pure.
 *
 * A payment type is a NAME the shop gives a way of paying, riding on one of
 * the database's base methods (`payment_method`). The base method is what
 * every sum already reads — the drawer, the register close, the receipts,
 * the reports — so a new type never needs those taught: Zelle IS 'transfer'
 * to the drawer, with "Zelle" and its reference kept beside it.
 *
 *   cash      counted in the drawer (the drawer's cash)
 *   card      a card taken at the counter outside the reader (card machine)
 *   check     a paper check
 *   transfer  money sent to the shop's account (Zelle, Cash App, Venmo…)
 *   other     anything else (financing companies, gift cards…)
 *
 * Cash and Card are not types: they are always on the counter (the card
 * READER is its own button). Store credit and layaway credit are never a
 * type (rule 19, 0193).
 */

export const PAYMENT_TYPE_BASES = ['transfer', 'check', 'card', 'other', 'cash'] as const
export type PaymentTypeBase = (typeof PAYMENT_TYPE_BASES)[number]

export function isPaymentTypeBase(v: unknown): v is PaymentTypeBase {
  return typeof v === 'string' && (PAYMENT_TYPE_BASES as ReadonlyArray<string>).includes(v)
}

export const PAYMENT_TYPE_NAME_MAX = 40
export const PAYMENT_REFERENCE_MAX = 80

/** What every shop starts with (patches/0196 seeds them). */
export const DEFAULT_PAYMENT_TYPES: ReadonlyArray<{ name: string; base: PaymentTypeBase; askReference: boolean }> = [
  { name: 'Zelle', base: 'transfer', askReference: true },
  { name: 'Cash App', base: 'transfer', askReference: true },
  { name: 'Venmo', base: 'transfer', askReference: true },
]

export type PaymentType = {
  id: string
  name: string
  base: PaymentTypeBase
  askReference: boolean
  isActive: boolean
  position: number
}

/** A name as saved: one space between words, trimmed, at most the max. */
export function cleanPaymentTypeName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, PAYMENT_TYPE_NAME_MAX)
}

/** A reference (check number, Zelle confirmation…) as saved, or null. */
export function cleanReference(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const s = raw.replace(/\s+/g, ' ').trim().slice(0, PAYMENT_REFERENCE_MAX)
  return s || null
}
