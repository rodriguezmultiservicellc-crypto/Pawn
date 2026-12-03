/**
 * Cancel a layaway and move its payments to another one (patches/0193).
 * Pure, whole cents. The database (layaway_cancel_move) works it out again;
 * this is the screen's preview and the action's first check.
 *
 *   fee    what the shop keeps: 0 … paid
 *   moved  paid − fee, up to what the other layaway still owes
 *   refund whatever is left, handed back in cash like a plain cancellation
 */

const cents = (x: number) => Math.round((Number.isFinite(x) ? x : 0) * 100)

export type LayawayMovePlan =
  | { ok: true; fee: number; moved: number; refund: number }
  | { ok: false; error: 'bad_fee' }

export function planLayawayMove(args: { paid: number; fee: number; targetBalance: number }): LayawayMovePlan {
  const paid = Math.max(0, cents(args.paid))
  const fee = cents(args.fee)
  if (fee < 0 || fee > paid) return { ok: false, error: 'bad_fee' }
  const owed = Math.max(0, cents(args.targetBalance))
  const moved = Math.min(paid - fee, owed)
  const refund = paid - fee - moved
  return { ok: true, fee: fee / 100, moved: moved / 100, refund: refund / 100 }
}

/** The fee the layaway's terms set: paid × cancellation_fee_pct, to the cent. */
export function defaultCancelFee(paid: number, feePct: number): number {
  return cents(Math.max(0, paid) * Math.max(0, feePct)) / 100
}
