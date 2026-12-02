/**
 * A pawn or layaway payment on the card reader (patches/0184). Pure.
 *
 *   start    → the server prices the payment (planPayment / the layaway's
 *              balance), creates the card_present PaymentIntent, writes a
 *              PENDING reader_charges row with the clerk's request, hands
 *              the intent to the reader. Nothing is on the ticket yet.
 *   approved → whoever sees it first (the counter's status check or the
 *              payment_intent.succeeded webhook) claims the row once and
 *              books the payment through the normal path
 *              (lib/pos/reader-charges-server.ts).
 *   cancel   → the reader stops, the intent is cancelled, the row is
 *              'canceled'. Approved at the last second → it is booked instead.
 */

import { z } from 'zod'
import { MAX_EXTENSION_PERIODS } from '@/lib/pawn/math'

export type ReaderChargeKind = 'loan_payment' | 'layaway_payment' | 'layaway_group_payment' | 'loan_group_payment'
export type ReaderChargeStatus = 'pending' | 'booking' | 'booked' | 'not_booked' | 'canceled'

/** What the clerk asked for on a pawn ticket — priced again when booked. */
export const loanReaderRequestSchema = z.object({
  periods: z.number().int().min(0).max(MAX_EXTENSION_PERIODS),
  new_due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  notes: z.string().max(2000).nullable(),
  /** Owner / manager override, role checked when the charge started. */
  principal_first: z.boolean().default(false),
})
export type LoanReaderRequest = z.infer<typeof loanReaderRequestSchema>

export const layawayReaderRequestSchema = z.object({
  notes: z.string().max(2000).nullable(),
})
export type LayawayReaderRequest = z.infer<typeof layawayReaderRequestSchema>

/** Pawn Pay together (patches/0186): one customer's tickets, one card charge. */
export const loanGroupReaderRequestSchema = z.object({
  lines: z
    .array(
      z.object({
        loan_id: z.string().uuid(),
        amount: z.number().positive(),
        periods: z.number().int().min(0).max(MAX_EXTENSION_PERIODS),
        new_due_date: z.string().regex(/^d{4}-d{2}-d{2}$/).nullable(),
      }),
    )
    .min(2),
  notes: z.string().max(2000).nullable(),
})

/** Pay together (patches/0185): one customer's layaways, one card charge. */
export const layawayGroupReaderRequestSchema = z.object({
  lines: z.array(z.object({ layaway_id: z.string().uuid(), amount: z.number().positive() })).min(1),
  notes: z.string().max(2000).nullable(),
})

/**
 * The card was charged exactly this payment. A ticket payment never asks
 * for a tip (the reader skips its tip screen), so a tip Stripe reports makes
 * it a mismatch like any other amount.
 */
export function chargeMatchesPayment(
  paymentAmount: number | string,
  intent: { amount?: number | null; amount_details?: { tip?: { amount?: number | null } | null } | null },
): boolean {
  const expected = Math.round(Number(paymentAmount) * 100)
  const tip = intent.amount_details?.tip?.amount ?? 0
  return Number.isFinite(expected) && expected > 0 && tip === 0 && intent.amount === expected
}

/** What the counter's reader dialog shows for a ticket payment. */
export type TicketReaderPoll =
  | { state: 'waiting' }
  | { state: 'declined'; message: string | null }
  | { state: 'canceled' }
  | {
      state: 'approved'
      /** false = the card WAS charged but the payment could not be written. */
      booked: boolean
      /** Pawn payment booked: its event (the receipt prints from it). */
      loanEventId: string | null
      /** Pay together booked: the visit (its combined receipt). */
      groupId: string | null
      /** Why it was not booked (an error key), when booked is false. */
      error: string | null
      cardLast4: string | null
    }

/** The dialog's view of a charge whose row already finished (or is being booked). */
export function pollFromRow(row: {
  status: ReaderChargeStatus
  booked_loan_event_id: string | null
  booked_payment_group_id: string | null
  error: string | null
  card_last4: string | null
}): TicketReaderPoll | null {
  switch (row.status) {
    case 'booked':
      return {
        state: 'approved',
        booked: true,
        loanEventId: row.booked_loan_event_id,
        groupId: row.booked_payment_group_id,
        error: null,
        cardLast4: row.card_last4,
      }
    case 'not_booked':
      return { state: 'approved', booked: false, loanEventId: null, groupId: null, error: row.error ?? 'generic', cardLast4: row.card_last4 }
    case 'canceled':
      return { state: 'canceled' }
    case 'booking':
      return { state: 'waiting' }
    default:
      return null // pending: ask Stripe
  }
}
