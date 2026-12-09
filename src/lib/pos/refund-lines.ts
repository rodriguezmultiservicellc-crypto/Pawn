/**
 * How a return's refund goes back: one line per way (patches/0211; Eddy,
 * 2026-12-09 — a layaway paid $50 in Lightspeed + $143.50 on the reader can
 * only get the $143.50 back through Stripe). Pure, whole cents; the return
 * screen and createReturnAction both use it, and the database checks the
 * same rules again (returns_refunds_check): each way once, cents, > 0, the
 * lines add up to what went back.
 */

export const REFUND_METHODS = ['cash', 'card', 'check', 'other', 'store_credit'] as const
export type RefundMethod = (typeof REFUND_METHODS)[number]

export type RefundLine = { method: RefundMethod; amount: number }

const cents = (v: number): number => Math.round(v * 100)
const money = (c: number): number => c / 100

export function isRefundMethod(v: unknown): v is RefundMethod {
  return typeof v === 'string' && (REFUND_METHODS as ReadonlyArray<string>).includes(v)
}

export type RefundLinesResult =
  | { ok: true; lines: RefundLine[] }
  | { ok: false; error: 'refund_lines_bad' | 'refund_lines_sum' }

/**
 * The lines the clerk sent, checked against the refund the server worked
 * out. Every way once, each amount > 0 in cents, the sum exactly `total`.
 */
export function checkRefundLines(raw: unknown, total: number): RefundLinesResult {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > REFUND_METHODS.length) {
    return { ok: false, error: 'refund_lines_bad' }
  }
  const seen = new Set<string>()
  const lines: RefundLine[] = []
  let sum = 0
  for (const item of raw) {
    const method = (item as { method?: unknown })?.method
    const amount = Number((item as { amount?: unknown })?.amount)
    if (!isRefundMethod(method) || seen.has(method)) return { ok: false, error: 'refund_lines_bad' }
    if (!Number.isFinite(amount) || amount <= 0 || Math.abs(cents(amount) - amount * 100) > 1e-6) {
      return { ok: false, error: 'refund_lines_bad' }
    }
    seen.add(method)
    sum += cents(amount)
    lines.push({ method, amount: money(cents(amount)) })
  }
  if (sum !== cents(total)) return { ok: false, error: 'refund_lines_sum' }
  return { ok: true, lines }
}

/** One way for all of it. */
export function singleRefund(method: RefundMethod, total: number): RefundLine[] {
  return total > 0 ? [{ method, amount: money(cents(total)) }] : []
}

/**
 * Stripe can give back only `cardAvailable` on the card: that much on the
 * card, the rest the other way (cash unless the clerk picks another).
 */
export function splitWithCard(total: number, cardAvailable: number, rest: Exclude<RefundMethod, 'card'> = 'cash'): RefundLine[] {
  const t = cents(total)
  const card = Math.max(0, Math.min(t, cents(cardAvailable)))
  const out: RefundLine[] = []
  if (card > 0) out.push({ method: 'card', amount: money(card) })
  if (t - card > 0) out.push({ method: rest, amount: money(t - card) })
  return out
}

/** What is still to place when the lines do not reach the total (negative = over). */
export function refundLeft(total: number, amounts: ReadonlyArray<number>): number {
  return money(cents(total) - amounts.reduce((s, a) => s + cents(Number.isFinite(a) ? a : 0), 0))
}

/**
 * The lines that really went back when Stripe stopped part way: the card
 * line becomes what it refunded (dropped at 0); the others stay.
 */
export function withCardRefunded(lines: ReadonlyArray<RefundLine>, cardRefunded: number): RefundLine[] {
  return lines
    .map((l) => (l.method === 'card' ? { method: l.method, amount: money(cents(cardRefunded)) } : l))
    .filter((l) => l.amount > 0)
}

/** The amount on one way (0 when it is not used). */
export function refundOn(lines: ReadonlyArray<RefundLine>, method: RefundMethod): number {
  return lines.find((l) => l.method === method)?.amount ?? 0
}

/**
 * A return's saved lines (returns.refunds), as the drawer and reports read
 * them. The database already checked them; anything unreadable counts as
 * nothing rather than throwing in a report.
 */
export function refundLinesOf(saved: unknown): RefundLine[] {
  if (!Array.isArray(saved)) return []
  const out: RefundLine[] = []
  for (const item of saved) {
    const method = (item as { method?: unknown })?.method
    const amount = Number((item as { amount?: unknown })?.amount)
    if (isRefundMethod(method) && Number.isFinite(amount) && amount > 0) out.push({ method, amount })
  }
  return out
}
