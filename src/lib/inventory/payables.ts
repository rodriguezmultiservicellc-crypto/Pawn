/**
 * What the shop owes its vendors (patches/0141; Eddy, 2026-11-29). Pure.
 *
 * An invoice (inventory_receipts) has terms — due on receipt, or net N days
 * — a due date, and paid_total (written only by vendor_payment_record /
 * vendor_payment_void). A payment can pay several invoices of one vendor;
 * the screen suggests paying the OLDEST due first (allocateOldestFirst),
 * the clerk may change it, and the database checks the result.
 */

import { addDaysIso } from '@/lib/pawn/math'

export const PAYMENT_METHODS = ['cash', 'check', 'card', 'transfer', 'other'] as const
export type VendorPaymentMethod = (typeof PAYMENT_METHODS)[number]

export const RECEIPT_TERMS = ['due_on_receipt', 'net'] as const
export type ReceiptTerms = (typeof RECEIPT_TERMS)[number]

/** The net-days choices offered first; any 1-365 may be typed. */
export const NET_DAY_CHOICES = [15, 30, 60, 90] as const

export type InvoiceStatus = 'paid' | 'open' | 'partial' | 'overdue' | 'voided' | 'memo'

/** A receipt as an invoice to pay (what the pages show). */
export type InvoiceView = {
  id: string
  receipt_number: string
  invoice_number: string | null
  vendor_id: string
  vendor: string
  received_on: string
  due_on: string
  terms: ReceiptTerms
  net_days: number | null
  total: number
  paid: number
  item_count: number
  /** Voided (patches/0220): owes nothing, takes no payment. */
  voided_at: string | null
  void_reason: string | null
  /** 'memo_bill' = what a sold / bought memo piece costs (patches/0325);
   *  'repair_bill' = what an outside workshop charged for a send-out (patches/0331). */
  kind: 'stock' | 'memo_bill' | 'repair_bill'
  /** A delivery received ON MEMO (patches/0328): owes nothing itself; its pieces' memo bills carry the money. */
  on_memo: boolean
}

/** A receipt that owes nothing and takes no payment: voided (0220) or received on memo (0328). Every owed sum uses this. */
export function owesNothing(inv: { voided_at: string | null; on_memo: boolean }): boolean {
  return inv.voided_at != null || inv.on_memo
}

export type PaymentView = {
  id: string
  payment_number: string
  vendor_id: string
  paid_on: string
  amount: number
  method: VendorPaymentMethod
  reference: string | null
  from_drawer: boolean
  notes: string | null
  voided_at: string | null
  void_reason: string | null
  allocations: Array<{ receipt_id: string; receipt_number: string; amount: number }>
}

const cents = (n: number): number => Math.round(n * 100)

/** received_on + the term's days (as the database sets due_on). */
export function dueDateFor(receivedOn: string, terms: ReceiptTerms, netDays: number | null): string {
  return terms === 'net' && netDays ? addDaysIso(receivedOn, netDays) : receivedOn
}

/** What is left to pay on an invoice, in dollars (never below 0; a voided
 *  invoice owes nothing, patches/0220). */
export function invoiceBalance(total: number, paid: number, voided = false): number {
  if (voided) return 0
  return Math.max(0, cents(total) - cents(paid)) / 100
}

/** paid · overdue (something left, due date passed in the shop's day) ·
 *  partial (something paid, something left) · open. */
export function invoiceStatus(
  inv: { total: number; paid: number; dueOn: string; voided?: boolean; memo?: boolean },
  today: string,
): InvoiceStatus {
  if (inv.voided) return 'voided'
  if (inv.memo) return 'memo'
  if (cents(inv.total) - cents(inv.paid) <= 0) return 'paid'
  if (inv.dueOn < today) return 'overdue'
  return cents(inv.paid) > 0 ? 'partial' : 'open'
}

export type OwedSummary = {
  owed: number
  overdue: number
  openCount: number
  overdueCount: number
}

/** What is owed and overdue, in all and per vendor, from invoices' totals
 *  and paid_total (cents, so it adds up exactly). */
export function summarizeOwed(
  invoices: ReadonlyArray<{ vendorId: string; total: number; paid: number; dueOn: string; voided?: boolean }>,
  today: string,
): { all: OwedSummary; byVendor: Record<string, OwedSummary> } {
  const blank = (): OwedSummary => ({ owed: 0, overdue: 0, openCount: 0, overdueCount: 0 })
  const all = blank()
  const byVendor: Record<string, OwedSummary> = {}
  for (const inv of invoices) {
    if (inv.voided) continue
    const left = cents(inv.total) - cents(inv.paid)
    if (left <= 0) continue
    const v = (byVendor[inv.vendorId] ??= blank())
    for (const s of [all, v]) {
      s.owed += left
      s.openCount += 1
      if (inv.dueOn < today) {
        s.overdue += left
        s.overdueCount += 1
      }
    }
  }
  for (const s of [all, ...Object.values(byVendor)]) {
    s.owed /= 100
    s.overdue /= 100
  }
  return { all, byVendor }
}

/**
 * `amount` spread over open invoices in the order given (oldest due first),
 * each up to its balance, in whole cents. What does not fit is `left`
 * (a payment may not be more than what is owed).
 */
export function allocateOldestFirst(
  amount: number,
  invoices: ReadonlyArray<{ id: string; balance: number }>,
): { allocations: Array<{ receiptId: string; amount: number }>; left: number } {
  let rest = Math.max(0, cents(amount))
  const allocations: Array<{ receiptId: string; amount: number }> = []
  for (const inv of invoices) {
    if (rest <= 0) break
    const take = Math.min(rest, cents(inv.balance))
    if (take <= 0) continue
    allocations.push({ receiptId: inv.id, amount: take / 100 })
    rest -= take
  }
  return { allocations, left: rest / 100 }
}

/** What is owed on bills due from today through `days` days ahead (not yet
 *  overdue), in whole cents → dollars, and how many (Accounting → Payables). */
export function dueSoon(
  invoices: ReadonlyArray<{ total: number; paid: number; dueOn: string; voided?: boolean }>,
  today: string,
  days = 7,
): { amount: number; count: number } {
  const end = new Date(`${today}T00:00:00Z`)
  end.setUTCDate(end.getUTCDate() + days)
  const last = end.toISOString().slice(0, 10)
  let left = 0
  let count = 0
  for (const inv of invoices) {
    if (inv.voided) continue
    const c = cents(inv.total) - cents(inv.paid)
    if (c <= 0 || inv.dueOn < today || inv.dueOn > last) continue
    left += c
    count += 1
  }
  return { amount: left / 100, count }
}
