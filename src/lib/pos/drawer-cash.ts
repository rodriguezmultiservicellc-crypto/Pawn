/**
 * The cash that went into and out of the drawer while it was open — what
 * "expected cash" at register close is made of, and what the Daily register
 * report shows line by line. ONE place: the close, the open-drawer card on
 * POS and the report all call loadDrawerCash, so they cannot disagree.
 *
 * Several registers may be open at once (patches/0189): a register keeps
 * only its own sources' lines (maskTenders, registers.ts), so the shop's
 * movements in a window are never counted in two drawers. loadDrawerTenders
 * reads every payment type; loadDrawerCash is its cash.
 *
 * Where each line comes from (all cash only; card, check, transfer and store
 * credit never touch the drawer):
 *
 *   IN   posSales        sale_payments — POS sales, layaway payments (the
 *                        layaway function writes every layaway payment
 *                        there too: never add layaway_payments on top),
 *                        metal sales. Never an IMPORTED payment
 *                        (legacy_ref, patches/0145): that cash went into
 *                        Lightspeed's drawer
 *   OUT  posRefunds      returns refunded in cash; layaway cancellation
 *                        refunds and voided layaway payments (a negative
 *                        layaway_payments row — the void's carries
 *                        reverses_payment_id, patches/0164 — the one
 *                        layaway money NOT mirrored in sale_payments);
 *                        sales voided in the window — their cash payments,
 *                        less what a cash return already gave back
 *   IN   pawnPayments    loan_events payments (Pay together included); a
 *                        voided payment's reversal row is negative and nets
 *                        it out (rule 23)
 *   OUT  pawnLoans       principal of loans written in the window (Pawn
 *                        hands the loan out in cash; imported loans never)
 *                        — the amount FIRST handed out (principal_at_issue)
 *                        — plus each same-day principal change made in the
 *                        window (loan_principal_changes.delta, patches/0278:
 *                        more = cash out, less = cash back in)
 *   IN   pawnLoanVoids   principal of a Pawn-made loan voided in the window
 *                        — the customer hands the loan back
 *   IN   repairPayments  repair deposits and pickup payments
 *                        (repair_ticket_events.payment_method, patches/0113)
 *   OUT  buys            buy_payouts (patches/0113)
 *   OUT  consignment     consignment_payouts
 *   OUT  vendorPayments  vendor_payments paid in cash FROM THE DRAWER
 *                        (from_drawer, patches/0141), less those voided in
 *                        the window (a void counts back on its own day,
 *                        as a pawn payment's reversal does). Read with the
 *                        admin client: the table has RLS on with no policy.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { allRows } from '@/lib/reports/all-rows'
import { createAdminClient } from '@/lib/supabase/admin'
import { DRAWER_TENDERS, drawerCashNet, type DrawerCashLines, type DrawerTender, type DrawerTenders } from './drawer-cash-lines'
import { refundLinesOf, refundOn, type RefundMethod } from './refund-lines'

// The lines and their net live in drawer-cash-lines.ts (no database import),
// so the browser's DrawerCashBreakdown can take them without this file's
// service-role client. Server code imports them from here as before.
export { DRAWER_LINES_IN, DRAWER_LINES_OUT, DRAWER_TENDERS, drawerCashNet, type DrawerCashLines, type DrawerTender, type DrawerTenders } from './drawer-cash-lines'

const r4 = (x: number): number => Math.round(x * 10000) / 10000
const n = (v: number | string | null | undefined): number => {
  const x = typeof v === 'number' ? v : Number(v ?? 0)
  return Number.isFinite(x) ? x : 0
}

export function emptyDrawerCash(): DrawerCashLines {
  return { posSales: 0, posRefunds: 0, pawnPayments: 0, pawnLoans: 0, pawnLoanVoids: 0, repairPayments: 0, buys: 0, consignment: 0, vendorPayments: 0 }
}

/** What should be in the drawer: the opening count plus the net. */
export function expectedDrawerCash(openingCash: number | string | null, l: DrawerCashLines): number {
  return r4(n(openingCash) + drawerCashNet(l))
}

/** The raw rows, as the loader reads them. Pure from here on. */
export type DrawerCashInput = {
  salePayments: Array<{ amount: number | string }>
  cashReturns: Array<{ total: number | string }>
  /** An undone return's money coming back (returns.repaid, patches/0212), on the day of the undo. */
  returnRepaid: Array<{ amount: number | string }>
  layawayRefunds: Array<{ amount: number | string }>
  /** Sales voided in the window, with ALL their payments and returns. */
  voidedSales: Array<{
    sale_payments: Array<{
      amount: number | string
      payment_method: string
      deleted_at: string | null
      card_present_status: string
      card_entry: string | null
    }> | null
    /** refunds = how each return went back (returns.refunds, patches/0211). */
    returns: Array<{ refunds: unknown; repaid?: unknown; deleted_at: string | null }> | null
  }>
  loanPayments: Array<{ amount: number | string | null }>
  loansWritten: Array<{ principal: number | string }>
  /** Same-day principal changes made in the window (patches/0278). Optional: older callers have none. */
  principalChanges?: Array<{ delta: number | string }>
  loansVoided: Array<{ principal: number | string }>
  repairPayments: Array<{ amount: number | string | null }>
  buyPayouts: Array<{ amount: number | string }>
  consignmentPayouts: Array<{ amount: number | string }>
  /** Cash vendor payments taken from the drawer in the window. */
  vendorPaymentsPaid: Array<{ amount: number | string }>
  /** Those voided in the window (whenever they were paid). */
  vendorPaymentsVoided: Array<{ amount: number | string }>
}

/**
 * The lines of ONE payment type. `input` holds only that type's rows (see
 * splitDrawerRows); the voided sales carry all their payments, so `tender`
 * picks which of them count.
 */
export function summarizeDrawerCash(i: DrawerCashInput, tender: DrawerTender = 'cash'): DrawerCashLines {
  const sum = <T>(rows: ReadonlyArray<T>, f: (r: T) => number) => r4(rows.reduce((s, r) => s + f(r), 0))

  // A voided sale gives back what it TOOK in this tender — the same rule as
  // money in (`paymentTookMoney`: a declined card try never came in, so it
  // never goes out; S-000129, 2026-12-15) — less what a return already gave
  // back for it in the same tender (counted on its own line).
  const voidedOut = sum(i.voidedSales, (s) => {
    const took = (s.sale_payments ?? [])
      .filter((p) => p.payment_method === tender && p.deleted_at == null && paymentTookMoney(p))
      .reduce((a, p) => a + n(p.amount), 0)
    const returned = (s.returns ?? [])
      .filter((r) => r.deleted_at == null)
      .reduce(
        (a, r) =>
          a + refundOn(refundLinesOf(r.refunds), tender as RefundMethod) - refundOn(refundLinesOf(r.repaid ?? []), tender as RefundMethod),
        0,
      )
    return Math.max(0, took - returned)
  })

  return {
    posSales: sum(i.salePayments, (p) => n(p.amount)),
    posRefunds: r4(
      sum(i.cashReturns, (r) => n(r.total)) - sum(i.returnRepaid, (r) => n(r.amount)) + sum(i.layawayRefunds, (p) => -n(p.amount)) + voidedOut,
    ),
    pawnPayments: sum(i.loanPayments, (e) => n(e.amount)),
    pawnLoans: r4(sum(i.loansWritten, (l) => n(l.principal)) + sum(i.principalChanges ?? [], (c) => n(c.delta))),
    pawnLoanVoids: sum(i.loansVoided, (l) => n(l.principal)),
    repairPayments: sum(i.repairPayments, (e) => n(e.amount)),
    buys: sum(i.buyPayouts, (p) => n(p.amount)),
    consignment: sum(i.consignmentPayouts, (p) => n(p.amount)),
    vendorPayments: r4(sum(i.vendorPaymentsPaid, (p) => n(p.amount)) - sum(i.vendorPaymentsVoided, (p) => n(p.amount))),
  }
}

/** A card tender that took money (a declined try is its own row). */
export const CARD_TOOK_MONEY = new Set(['succeeded', 'not_used', 'refunded'])

/**
 * Did this sale payment put money in the drawer? Any tender but card: yes.
 * Card: only when taken AT THE COUNTER (card_entry — never an online
 * Checkout) and not a declined try. The ONE rule for money in (a payment)
 * and money out (a voided sale giving its payments back).
 */
export function paymentTookMoney(p: { payment_method: string; card_present_status: string; card_entry: string | null }): boolean {
  return p.payment_method !== 'card' || (p.card_entry != null && CARD_TOOK_MONEY.has(p.card_present_status))
}

const isTender = (m: string | null | undefined): m is DrawerTender =>
  (DRAWER_TENDERS as ReadonlyArray<string>).includes(m ?? '')

/** The rows as the loader reads them: every payment type, with its type. */
export type DrawerRawRows = {
  salePayments: Array<{ amount: number | string; payment_method: string; card_present_status: string; card_entry: string | null }>
  /** returns.refunds: one return may go back several ways (patches/0211). */
  returns: Array<{ refunds: unknown }>
  /** Returns undone in the window (patches/0212): how the money came back. */
  returnRepaid: Array<{ repaid: unknown }>
  layawayRefunds: Array<{ amount: number | string; payment_method: string }>
  voidedSales: DrawerCashInput['voidedSales']
  loanPayments: Array<{ amount: number | string | null; payment_method: string | null; stripe_session_id: string | null }>
  loansWritten: DrawerCashInput['loansWritten']
  /** Same-day principal changes made in the window (patches/0278); cash. */
  principalChanges?: NonNullable<DrawerCashInput['principalChanges']>
  loansVoided: DrawerCashInput['loansVoided']
  repairPayments: Array<{ amount: number | string | null; payment_method: string | null }>
  buyPayouts: Array<{ amount: number | string; payout_method: string }>
  consignmentPayouts: Array<{ amount: number | string; payout_method: string }>
  vendorPaymentsPaid: DrawerCashInput['vendorPaymentsPaid']
  vendorPaymentsVoided: DrawerCashInput['vendorPaymentsVoided']
}

/**
 * Splits the rows by payment type (patches/0189). Cash keeps exactly the
 * rows it always had. Card counts only what was taken AT THE COUNTER — on
 * the reader or the card machine (card_entry), never a declined try, never
 * an online Checkout (a pawn payment with a stripe_session_id). Loans out,
 * voided loans and vendor payments from the drawer are cash only. Store
 * credit is no tender.
 */
export function splitDrawerRows(raw: DrawerRawRows): Record<DrawerTender, DrawerCashInput> {
  const empty = (): DrawerCashInput => ({
    salePayments: [], cashReturns: [], returnRepaid: [], layawayRefunds: [], voidedSales: raw.voidedSales,
    loanPayments: [], loansWritten: [], loansVoided: [], repairPayments: [], buyPayouts: [],
    consignmentPayouts: [], vendorPaymentsPaid: [], vendorPaymentsVoided: [],
  })
  const out = Object.fromEntries(DRAWER_TENDERS.map((t) => [t, empty()])) as Record<DrawerTender, DrawerCashInput>

  for (const p of raw.salePayments) {
    if (!isTender(p.payment_method)) continue
    if (!paymentTookMoney(p)) continue
    out[p.payment_method].salePayments.push({ amount: p.amount })
  }
  // Each way a return went back counts on its own payment type (0211).
  for (const r of raw.returns) {
    for (const l of refundLinesOf(r.refunds)) if (isTender(l.method)) out[l.method].cashReturns.push({ total: l.amount })
  }
  // An undone return: its money back in, each way on its own payment type —
  // a card refund canceled before it was sent nets the card line out (0212).
  for (const r of raw.returnRepaid) {
    for (const l of refundLinesOf(r.repaid)) if (isTender(l.method)) out[l.method].returnRepaid.push({ amount: l.amount })
  }
  for (const p of raw.layawayRefunds) if (isTender(p.payment_method)) out[p.payment_method].layawayRefunds.push({ amount: p.amount })
  for (const e of raw.loanPayments) {
    if (!isTender(e.payment_method)) continue
    if (e.payment_method !== 'cash' && e.stripe_session_id != null) continue
    out[e.payment_method].loanPayments.push({ amount: e.amount })
  }
  for (const e of raw.repairPayments) if (isTender(e.payment_method)) out[e.payment_method].repairPayments.push({ amount: e.amount })
  for (const p of raw.buyPayouts) if (isTender(p.payout_method)) out[p.payout_method].buyPayouts.push({ amount: p.amount })
  for (const p of raw.consignmentPayouts) if (isTender(p.payout_method)) out[p.payout_method].consignmentPayouts.push({ amount: p.amount })
  out.cash.loansWritten = raw.loansWritten
  out.cash.principalChanges = raw.principalChanges ?? []
  out.cash.loansVoided = raw.loansVoided
  out.cash.vendorPaymentsPaid = raw.vendorPaymentsPaid
  out.cash.vendorPaymentsVoided = raw.vendorPaymentsVoided
  return out
}

/** Every payment type's lines, from the raw rows. Pure. */
export function summarizeDrawerTenders(raw: DrawerRawRows): DrawerTenders {
  const split = splitDrawerRows(raw)
  return Object.fromEntries(DRAWER_TENDERS.map((t) => [t, summarizeDrawerCash(split[t], t)])) as DrawerTenders
}

/**
 * Every cash movement of the shop in [from, to). `to` null = up to now (an
 * open drawer). Caller MUST have gated the tenant (requireRoleInTenant /
 * getCtx); every query also filters by tenant_id (rule 8).
 */
export async function loadDrawerCash(args: {
  supabase: SupabaseClient<Database>
  tenantId: string
  from: string
  to: string | null
}): Promise<DrawerCashLines> {
  return (await loadDrawerTenders(args)).cash
}

/**
 * Every money movement of the shop in [from, to), by payment type. A
 * register keeps only its own sources' lines (maskTenders, registers.ts).
 */
export async function loadDrawerTenders(args: {
  supabase: SupabaseClient<Database>
  tenantId: string
  from: string
  to: string | null
}): Promise<DrawerTenders> {
  const { supabase, tenantId, from } = args
  const to = args.to ?? new Date(Date.now() + 60_000).toISOString()
  // vendor_payments has RLS on with no policy (patches/0141); the caller
  // gated the tenant, and every query here filters by it.
  const admin = createAdminClient()

  const [
    salePayments,
    returns,
    returnRepaid,
    layawayRefunds,
    voidedSales,
    loanPayments,
    loansWritten,
    loanVoidEvents,
    repairPayments,
    buyPayouts,
    consignmentPayouts,
    vendorPaymentsPaid,
    vendorPaymentsVoided,
    principalChanges,
  ] = await Promise.all([
    // Every payment type; counter sales only — never an online order's nor a
    // Shopify / WooCommerce sale's (the channel took that money, patches/0275),
    // nor an IMPORTED payment (legacy_ref, patches/0145).
    allRows<DrawerRawRows['salePayments'][number]>('drawer_sale_payments', (a, b) =>
      supabase.from('sale_payments')
        .select('amount, payment_method, card_present_status, card_entry, id, sales!inner(channel)')
        .eq('tenant_id', tenantId).eq('sales.channel', 'counter')
        .is('deleted_at', null).is('legacy_ref', null)
        .gte('occurred_at', from).lt('occurred_at', to).order('id').range(a, b),
    ),
    allRows<DrawerRawRows['returns'][number]>('drawer_returns', (a, b) =>
      supabase.from('returns').select('refunds, id').eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .gte('created_at', from).lt('created_at', to).order('id').range(a, b),
    ),
    // Returns undone in the window: their money came back (patches/0212).
    allRows<DrawerRawRows['returnRepaid'][number]>('drawer_return_repaid', (a, b) =>
      supabase.from('returns').select('repaid, id').eq('tenant_id', tenantId)
        .is('deleted_at', null).eq('status', 'voided')
        .gte('voided_at', from).lt('voided_at', to).order('id').range(a, b),
    ),
    allRows<DrawerRawRows['layawayRefunds'][number]>('drawer_layaway_refunds', (a, b) =>
      supabase.from('layaway_payments').select('amount, payment_method, id').eq('tenant_id', tenantId)
        .lt('amount', 0).is('deleted_at', null).is('legacy_ref', null)
        .gte('occurred_at', from).lt('occurred_at', to).order('id').range(a, b),
    ),
    allRows<DrawerCashInput['voidedSales'][number]>('drawer_voided_sales', (a, b) =>
      supabase.from('sales')
        .select('id, sale_payments(amount, payment_method, deleted_at, card_present_status, card_entry), returns(refunds, repaid, deleted_at)')
        .eq('tenant_id', tenantId).eq('status', 'voided').eq('channel', 'counter').is('legacy_ref', null)
        .gte('voided_at', from).lt('voided_at', to).order('id').range(a, b),
    ),
    allRows<DrawerRawRows['loanPayments'][number]>('drawer_loan_payments', (a, b) =>
      supabase.from('loan_events').select('amount, payment_method, stripe_session_id, id').eq('tenant_id', tenantId)
        .eq('event_type', 'payment').is('legacy_ref', null)
        .gte('occurred_at', from).lt('occurred_at', to).order('id').range(a, b),
    ),
    allRows<{ principal: number; principal_at_issue: number | null }>('drawer_loans_written', (a, b) =>
      supabase.from('loans').select('principal, principal_at_issue, id').eq('tenant_id', tenantId)
        .is('legacy_ref', null).is('deleted_at', null)
        .gte('created_at', from).lt('created_at', to).order('id').range(a, b),
    ),
    allRows<{ loan: { principal: number; legacy_ref: string | null } | null }>('drawer_loan_voids', (a, b) =>
      supabase.from('loan_events').select('id, loan:loans(principal, legacy_ref)').eq('tenant_id', tenantId)
        .eq('event_type', 'void')
        .gte('occurred_at', from).lt('occurred_at', to).order('id').range(a, b),
    ),
    allRows<DrawerRawRows['repairPayments'][number]>('drawer_repair_payments', (a, b) =>
      supabase.from('repair_ticket_events').select('amount, payment_method, id').eq('tenant_id', tenantId)
        .not('payment_method', 'is', null)
        .gte('occurred_at', from).lt('occurred_at', to).order('id').range(a, b),
    ),
    allRows<DrawerRawRows['buyPayouts'][number]>('drawer_buy_payouts', (a, b) =>
      supabase.from('buy_payouts').select('amount, payout_method, id').eq('tenant_id', tenantId)
        .gte('paid_at', from).lt('paid_at', to).order('id').range(a, b),
    ),
    allRows<DrawerRawRows['consignmentPayouts'][number]>('drawer_consignment_payouts', (a, b) =>
      supabase.from('consignment_payouts').select('amount, payout_method, id').eq('tenant_id', tenantId)
        .gte('paid_at', from).lt('paid_at', to).order('id').range(a, b),
    ),
    allRows<{ amount: number }>('drawer_vendor_payments', (a, b) =>
      admin.from('vendor_payments').select('amount, id').eq('tenant_id', tenantId)
        .eq('from_drawer', true)
        .gte('created_at', from).lt('created_at', to).order('id').range(a, b),
    ),
    allRows<{ amount: number }>('drawer_vendor_payment_voids', (a, b) =>
      admin.from('vendor_payments').select('amount, id').eq('tenant_id', tenantId)
        .eq('from_drawer', true)
        .gte('voided_at', from).lt('voided_at', to).order('id').range(a, b),
    ),
    // Same-day principal changes (patches/0278): RLS on, no policy — admin client.
    allRows<{ delta: number }>('drawer_principal_changes', (a, b) =>
      admin.from('loan_principal_changes').select('delta, id').eq('tenant_id', tenantId)
        .gte('created_at', from).lt('created_at', to).order('id').range(a, b),
    ),
  ])

  return summarizeDrawerTenders({
    salePayments,
    returns,
    returnRepaid,
    layawayRefunds,
    voidedSales,
    loanPayments,
    // The amount FIRST handed out; a change counts on its own day (patches/0278).
    loansWritten: loansWritten.map((l) => ({ principal: l.principal_at_issue ?? l.principal })),
    principalChanges,
    loansVoided: loanVoidEvents
      .filter((e) => e.loan != null && e.loan.legacy_ref == null)
      .map((e) => ({ principal: e.loan!.principal })),
    repairPayments,
    buyPayouts,
    consignmentPayouts,
    vendorPaymentsPaid,
    vendorPaymentsVoided,
  })
}
