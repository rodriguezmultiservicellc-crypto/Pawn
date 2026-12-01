/**
 * Live Sale (TikTok live, patches/0152) — pure rules shared by the staff
 * screen, the buyer's pay page and the server. Tested in live.test.ts.
 *
 * A live hold is an online order with source = 'live': the clerk holds a
 * piece for the buyer's TikTok username (live_order_hold), the buyer opens
 * the link, fills in contact + pickup / shipping and pays by card
 * (live_order_checkout → Stripe Checkout → online_order_paid).
 */

import { z } from 'zod'

/** TikTok usernames: letters, digits, "_" and "."; 2-24 characters. Stored lower case, no "@". */
export const LIVE_HANDLE_RE = /^[a-z0-9._]{2,24}$/

/** "@Some.Buyer " → "some.buyer"; null when it is not a TikTok username. */
export function normalizeHandle(raw: string): string | null {
  const h = raw.trim().replace(/^@+/, '').toLowerCase()
  return LIVE_HANDLE_RE.test(h) ? h : null
}

/** Who an order is for, on staff screens: the buyer's name, else "@handle". */
export function orderBuyerLabel(contactName: string | null, liveHandle: string | null): string {
  if (contactName) return contactName
  return liveHandle ? `@${liveHandle}` : '—'
}

export const liveHoldSchema = z.object({
  itemId: z.uuid(),
  handle: z.string().transform((v, ctx) => {
    const h = normalizeHandle(v)
    if (!h) {
      ctx.addIssue({ code: 'custom', message: 'bad_handle' })
      return z.NEVER
    }
    return h
  }),
  /** Dollars; empty = the piece's list price. */
  price: z
    .union([z.literal(''), z.null(), z.coerce.number().positive().max(1_000_000)])
    .transform((v) => (v === '' || v === null ? null : Math.round(v * 100) / 100)),
})
export type LiveHoldInput = z.input<typeof liveHoldSchema>

/** Refusals the staff screen can show (t.liveSale.errors keys). */
export const LIVE_HOLD_ERRORS = [
  'checkout_off',
  'bad_handle',
  'item_unavailable',
  'price_required',
  'consignment_below_floor_price',
  'order_over_limit',
  'not_found',
  // patches/0153: a firearm is never held for an online buyer.
  'firearm_not_online',
] as const
export type LiveHoldError = (typeof LIVE_HOLD_ERRORS)[number] | 'generic'

export function liveHoldError(message: string | null | undefined): LiveHoldError {
  const m = message ?? ''
  return LIVE_HOLD_ERRORS.find((t) => m.includes(t)) ?? 'generic'
}
