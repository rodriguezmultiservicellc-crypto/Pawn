/**
 * Repair handoff R3 — Sol store to Sol store (patches/0334). Pure.
 *
 * The STORE sends a repair to a WORKSHOP that is another Sol store. The
 * workshop gets a trade repair ticket in its own Sol; every status / quote
 * change there is copied onto the store's send-out (partner_status). The
 * database writes everything; these are the rules the screens share.
 */

/** Where a Sol workshop's job stands — also the CHECK on
 *  repair_sendouts.partner_status (change both). */
export const PARTNER_STATUSES = ['sent', 'quoted', 'awaiting_approval', 'in_work', 'ready', 'shipped_back', 'cancelled'] as const
export type PartnerStatus = (typeof PARTNER_STATUSES)[number]

export function partnerStatusOf(raw: unknown): PartnerStatus | null {
  return (PARTNER_STATUSES as ReadonlyArray<string>).includes(String(raw)) ? (raw as PartnerStatus) : null
}

/** The store can receive a Sol workshop's job back only once the workshop
 *  shipped it (or cancelled the job) — repair_partner_not_shipped. */
export function partnerCanReceive(status: PartnerStatus | null): boolean {
  return status === null || status === 'shipped_back' || status === 'cancelled'
}

/** How a workshop store records a payment of what a partner store owes —
 *  also the CHECK on repair_partner_charge_payments.method (change both). */
export const PARTNER_PAY_METHODS = ['cash', 'check', 'transfer', 'card', 'other'] as const
export type PartnerPayMethod = (typeof PARTNER_PAY_METHODS)[number]

/** The refusals of 0334's functions, as one code the screens translate. */
export const PARTNER_ERRORS = [
  'repair_partner_same_store',
  'repair_partner_store_not_found',
  'repair_partner_repair_off',
  'repair_partner_workshop_no_bench',
  'repair_partner_exists',
  'repair_partner_reason_required',
  'repair_partner_not_found',
  'repair_partner_ended',
  'repair_partner_not_connected',
  'repair_partner_paused',
  'repair_partner_workshop_off',
  'repair_partner_not_partner_job',
  'repair_partner_not_ready',
  'repair_partner_sendout_closed',
  'repair_partner_not_shipped',
  'repair_partner_started',
  'repair_partner_amount_invalid',
  'repair_partner_method_invalid',
  'repair_partner_date_invalid',
  'repair_partner_text_too_long',
  'repair_partner_charge_not_found',
  'repair_partner_over_balance',
  'repair_partner_payment_not_found',
  'repair_partner_payment_voided',
  'repair_partner_customer_in_use',
] as const
export type PartnerError = (typeof PARTNER_ERRORS)[number] | 'not_allowed' | 'invalid' | 'failed'

export function partnerErrorCode(message: string | null | undefined): PartnerError {
  const head = (message ?? '').split(':')[0].trim()
  return (PARTNER_ERRORS as ReadonlyArray<string>).includes(head) ? (head as PartnerError) : 'failed'
}

/** What a partner store owes on one charge: open, overdue, or paid. Money in
 *  whole cents (rule 11: never add floats). */
export type ChargeState = 'paid' | 'overdue' | 'open'

export function chargeState(amount: number, paidTotal: number, dueOn: string, today: string): ChargeState {
  if (cents(amount) - cents(paidTotal) <= 0) return 'paid'
  return dueOn < today ? 'overdue' : 'open'
}

export function chargeBalance(amount: number, paidTotal: number): number {
  return Math.max(cents(amount) - cents(paidTotal), 0) / 100
}

function cents(n: number): number {
  return Math.round(n * 100)
}

/** Which of A's items is which of the workshop's: the workshop numbers them
 *  1..n in the order of A's item numbers (repair_partner_open_job). */
export function pairLines<A extends { lineIndex: number }, B extends { lineIndex: number }>(
  from: ReadonlyArray<A>,
  to: ReadonlyArray<B>,
): Array<{ from: A; to: B }> {
  const a = [...from].sort((x, y) => x.lineIndex - y.lineIndex)
  const b = [...to].sort((x, y) => x.lineIndex - y.lineIndex)
  return a.slice(0, b.length).map((x, i) => ({ from: x, to: b[i] }))
}
