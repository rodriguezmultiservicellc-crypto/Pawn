/**
 * What the layaway page shows (Eddy, 2026-12-07, layaway-detail-page-
 * simplification.md). Pure: the page passes what the database stored, this
 * works out the status block, the item math, the cancellation summary and
 * which payment was the down payment. Never a constant: discount and tax
 * come from the sale (rule 20).
 */

import { layawayStanding } from '@/lib/collections/aging'
import { parseTaxBreakdown } from './sales-tax'

const cents = (x: number) => Math.round((Number.isFinite(x) ? x : 0) * 100)
const money = (c: number) => c / 100

// ── Status block ────────────────────────────────────────────────────────────

export type LayawayStatusView =
  | { kind: 'active'; left: number; paid: number; total: number; nextDue: string | null; daysLate: 0 }
  | { kind: 'past_due'; left: number; paid: number; total: number; nextDue: string; daysLate: number }
  | { kind: 'completed'; total: number; lastPaymentAt: string | null }
  | { kind: 'cancelled'; at: string | null }
  | { kind: 'other'; status: string }

/**
 * Active → how much is left and the next installment not covered yet
 * (layawayStanding, the Collections math); past due when that date has gone
 * by. `today` is the SHOP's day (YYYY-MM-DD).
 */
export function layawayStatusView(
  l: {
    status: string
    total_due: number
    paid_total: number
    down_payment: number
    schedule_kind: string
    first_payment_due: string | null
    final_due_date: string | null
    cancelled_at: string | null
  },
  lastPaymentAt: string | null,
  today: string,
): LayawayStatusView {
  if (l.status === 'completed') return { kind: 'completed', total: l.total_due, lastPaymentAt }
  if (l.status === 'cancelled') return { kind: 'cancelled', at: l.cancelled_at }
  if (l.status !== 'active') return { kind: 'other', status: l.status }

  const s = layawayStanding(
    {
      scheduleKind: l.schedule_kind,
      firstPaymentDue: l.first_payment_due,
      finalDueDate: l.final_due_date,
      totalDue: l.total_due,
      downPayment: l.down_payment,
      paidTotal: l.paid_total,
    },
    today,
  )
  const left = money(Math.max(0, cents(l.total_due) - cents(l.paid_total)))
  const nextDue = s.dueDates.length > 0 ? (s.dueDates[s.coveredSoFar] ?? l.final_due_date) : l.final_due_date
  if (s.daysLate > 0 && nextDue) {
    return { kind: 'past_due', left, paid: l.paid_total, total: l.total_due, nextDue, daysLate: s.daysLate }
  }
  return { kind: 'active', left, paid: l.paid_total, total: l.total_due, nextDue, daysLate: 0 }
}

// ── Item math ───────────────────────────────────────────────────────────────

export type ItemMath = {
  /** Each line before any discount: unit price × quantity. */
  lines: Array<{ id: string; gross: number }>
  /** Line discounts + the sale's own discount. 0 = no Discount line. */
  discount: number
  /** One line per tax line the sale kept, or one flat line. */
  tax: Array<{ name: string | null; ratePct: string | null; amount: number }>
  exempt: boolean
  total: number
  /** gross − discount + tax = total, to the cent. */
  reconciles: boolean
}

export function layawayItemMath(
  items: ReadonlyArray<{ id: string; quantity: number; unit_price: number; line_discount: number }>,
  sale: {
    discount_amount: number
    tax_amount: number
    tax_rate: number | null
    tax_breakdown: unknown
    tax_exempt: boolean
    total: number
  },
): ItemMath {
  const lines = items.map((it) => ({ id: it.id, gross: money(cents(it.unit_price * it.quantity)) }))
  const discountC = items.reduce((s, it) => s + cents(it.line_discount), 0) + cents(sale.discount_amount)
  let tax: ItemMath['tax'] = []
  if (!sale.tax_exempt) {
    const parts = parseTaxBreakdown(sale.tax_breakdown)
    if (parts.length > 0) {
      tax = parts.map((p) => ({ name: p.name, ratePct: pct(p.rate), amount: p.tax }))
    } else if (cents(sale.tax_amount) !== 0) {
      tax = [{ name: null, ratePct: sale.tax_rate != null && sale.tax_rate > 0 ? pct(sale.tax_rate) : null, amount: sale.tax_amount }]
    }
  }
  const grossC = lines.reduce((s, l) => s + cents(l.gross), 0)
  const taxC = tax.reduce((s, t) => s + cents(t.amount), 0)
  return {
    lines,
    discount: money(discountC),
    tax,
    exempt: sale.tax_exempt,
    total: sale.total,
    reconciles: grossC - discountC + taxC === cents(sale.total),
  }
}

function pct(fraction: number): string {
  return String(Math.round(fraction * 10000) / 100)
}

// ── Payments ────────────────────────────────────────────────────────────────

type PayRow = { id: string; amount: number; payment_method: string; occurred_at: string; reverses_occurred_at: string | null }

/** The down payment: the first money in, when the layaway took one. */
export function downPaymentId(payments: ReadonlyArray<PayRow>, downPayment: number): string | null {
  if (!(cents(downPayment) > 0)) return null
  const first = [...payments]
    .filter((p) => p.amount > 0)
    .sort((a, b) => (a.occurred_at < b.occurred_at ? -1 : a.occurred_at > b.occurred_at ? 1 : 0))[0]
  return first?.id ?? null
}

/** The newest money in (the "last payment" of a paid-off layaway). */
export function lastPaymentAt(payments: ReadonlyArray<PayRow>): string | null {
  let at: string | null = null
  for (const p of payments) if (p.amount > 0 && (at == null || p.occurred_at > at)) at = p.occurred_at
  return at
}

/**
 * Where a cancelled layaway's money went: the negative rows that are not a
 * payment's void — cash refunded, put on store credit (patches/0204), moved
 * to another layaway (0193). What is left of the paid total is the fee kept.
 */
export function cancellationSummary(
  payments: ReadonlyArray<PayRow & { reverses: boolean }>,
  paidTotal: number,
): { refunded: number; toStoreCredit: number; moved: number; feeKept: number } {
  let refundC = 0
  let creditC = 0
  let movedC = 0
  for (const p of payments) {
    if (p.amount >= 0 || p.reverses) continue
    const c = -cents(p.amount)
    if (p.payment_method === 'store_credit') creditC += c
    else if (p.payment_method === 'layaway_credit') movedC += c
    else refundC += c
  }
  return {
    refunded: money(refundC),
    toStoreCredit: money(creditC),
    moved: money(movedC),
    feeKept: money(Math.max(0, cents(paidTotal) - refundC - creditC - movedC)),
  }
}

/** "2026-02-04" → "02/04/2026" (a calendar day, no timezone shift). */
export function calendarDay(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return ''
  return `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`
}
