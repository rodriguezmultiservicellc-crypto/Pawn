/**
 * Daily register report — one row per register session in the date range.
 *
 * Each session is one register's drawer (patches/0189). Its money is the
 * shop's movements while it was open KEEPING ONLY its register's sources
 * (loadDrawerTenders + maskTenders) — the same numbers its close used, so
 * the report and the close always agree. Card: the counter card tenders of
 * those sources.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { reportBounds } from './range'
import type { Database } from '@/types/database'
import type { ReportRange, ReportResult } from './types'
import { DRAWER_LINES_IN, DRAWER_LINES_OUT, drawerCashNet, loadDrawerTenders } from '@/lib/pos/drawer-cash'
import { maskTenders } from '@/lib/pos/registers'
import { loadRegisters, type RegisterRow } from '@/lib/pos/registers-server'
import { allRows } from './all-rows'

export type DailyRegisterRow = {
  session_id: string
  tenant_id: string
  /** Which drawer (patches/0189). */
  register_name: string
  closure_number: number | null
  status: string
  opened_at: string
  closed_at: string | null
  opening_cash: number
  /** Cash in at the POS: sales, layaway payments, metal sales. */
  cash_sales: number
  /** Cash out at the POS: refunds, voided sales, layaway cancellations. */
  cash_refunds: number
  pawn_payments: number
  pawn_loans: number
  pawn_loan_voids: number
  repair_payments: number
  buys: number
  consignment_payouts: number
  /** Vendors paid in cash from the drawer (patches/0141). */
  vendor_payments: number
  /** Cash in less cash out while the drawer was open. */
  cash_net: number
  card_sales: number
  card_refunds: number
  expected_cash: number | null
  closing_cash_counted: number | null
  cash_variance: number | null
  card_batch_total: number | null
  notes: string | null
}

export async function getDailyRegister(args: {
  supabase: SupabaseClient<Database>
  tenantIds: ReadonlyArray<string>
  range: ReportRange
}): Promise<ReportResult<DailyRegisterRow>> {
  const { supabase, tenantIds, range } = args

  // Compare against opened_at >= from and opened_at < (to+1).
  // The shop's day, not UTC's (REVIEW-2026-11-11 finding 10).
  const { fromIso, toExclusiveIso } = reportBounds(range)

  const { data: sessions, error } = await supabase
    .from('register_sessions')
    .select(
      'id, tenant_id, register_id, closure_number, status, opened_at, closed_at, opening_cash, expected_cash, closing_cash_counted, cash_variance, card_batch_total, notes',
    )
    .in('tenant_id', tenantIds as string[])
    .is('deleted_at', null)
    .gte('opened_at', fromIso)
    .lt('opened_at', toExclusiveIso)
    .order('opened_at', { ascending: false })

  if (error) throw new Error(`daily_register_query_failed: ${error.message}`)

  // Each session counts only its register's money (patches/0189): the
  // shop's movements in its window, its register's sources kept — the same
  // numbers as its close. Card = the counter card tenders of those sources
  // (reader / card machine, never a declined try, never online).
  const registersByTenant = new Map<string, RegisterRow[]>()
  for (const tid of new Set((sessions ?? []).map((s) => s.tenant_id))) {
    registersByTenant.set(tid, await loadRegisters(tid))
  }
  const registerOf = (s: { tenant_id: string; register_id: string }) =>
    registersByTenant.get(s.tenant_id)?.find((r) => r.id === s.register_id) ?? null

  const moneyBySession = await Promise.all(
    (sessions ?? []).map(async (s) => {
      const all = await loadDrawerTenders({ supabase, tenantId: s.tenant_id, from: s.opened_at, to: s.closed_at })
      return maskTenders(all, registerOf(s)?.cash_sources ?? [])
    }),
  )

  const rows: DailyRegisterRow[] = (sessions ?? []).map((s, i) => {
    const cash = moneyBySession[i].cash
    const card = moneyBySession[i].card
    return {
      session_id: s.id,
      tenant_id: s.tenant_id,
      register_name: registerOf(s)?.name ?? '',
      closure_number: s.closure_number,
      status: s.status,
      opened_at: s.opened_at,
      closed_at: s.closed_at,
      opening_cash: Number(s.opening_cash),
      cash_sales: cash.posSales,
      cash_refunds: cash.posRefunds,
      pawn_payments: cash.pawnPayments,
      pawn_loans: cash.pawnLoans,
      pawn_loan_voids: cash.pawnLoanVoids,
      repair_payments: cash.repairPayments,
      buys: cash.buys,
      consignment_payouts: cash.consignment,
      vendor_payments: cash.vendorPayments,
      cash_net: drawerCashNet(cash),
      card_sales: DRAWER_LINES_IN.reduce((a, k) => a + card[k], 0),
      card_refunds: DRAWER_LINES_OUT.reduce((a, k) => a + card[k], 0),
      expected_cash: s.expected_cash == null ? null : Number(s.expected_cash),
      closing_cash_counted:
        s.closing_cash_counted == null ? null : Number(s.closing_cash_counted),
      cash_variance: s.cash_variance == null ? null : Number(s.cash_variance),
      card_batch_total:
        s.card_batch_total == null ? null : Number(s.card_batch_total),
      notes: s.notes,
    }
  })

  const totals = rows.reduce(
    (acc, r) => {
      acc.cash_sales += r.cash_sales
      acc.cash_refunds += r.cash_refunds
      acc.pawn_payments += r.pawn_payments
      acc.pawn_loans += r.pawn_loans
      acc.cash_net += r.cash_net
      acc.card_sales += r.card_sales
      acc.card_refunds += r.card_refunds
      acc.opening_cash += r.opening_cash
      return acc
    },
    {
      cash_sales: 0,
      cash_refunds: 0,
      pawn_payments: 0,
      pawn_loans: 0,
      cash_net: 0,
      card_sales: 0,
      card_refunds: 0,
      opening_cash: 0,
    },
  )

  // Online store sales (patches/0078): paid by card on the website, never
  // in a drawer, so they sit on their own line beside the session rows.
  const online = await allRows<{ total: number | string }>('daily_register_online', (from, to) =>
    supabase
      .from('sales')
      .select('id, total')
      .in('tenant_id', tenantIds as string[])
      .eq('channel', 'online')
      .is('deleted_at', null)
      .neq('status', 'voided')
      .gte('completed_at', fromIso)
      .lt('completed_at', toExclusiveIso)
      .order('id', { ascending: true })
      .range(from, to),
  )
  const onlineTotals = {
    online_sales: online.reduce((acc, s) => acc + Number(s.total), 0),
    online_count: online.length,
  }

  // Shopify / WooCommerce sales (patches/0275): the channel took the money in
  // the shop's own account — never in a drawer, each on its own line.
  const channelSales = await allRows<{ channel: string; total: number | string }>('daily_register_channels', (from, to) =>
    supabase
      .from('sales')
      .select('id, channel, total')
      .in('tenant_id', tenantIds as string[])
      .in('channel', ['shopify', 'woocommerce'])
      .is('deleted_at', null)
      .neq('status', 'voided')
      .gte('completed_at', fromIso)
      .lt('completed_at', toExclusiveIso)
      .order('id', { ascending: true })
      .range(from, to),
  )
  const channelTotals = {
    shopify_sales: 0,
    shopify_count: 0,
    woocommerce_sales: 0,
    woocommerce_count: 0,
  }
  for (const s of channelSales) {
    if (s.channel === 'shopify') {
      channelTotals.shopify_sales += Number(s.total)
      channelTotals.shopify_count += 1
    } else if (s.channel === 'woocommerce') {
      channelTotals.woocommerce_sales += Number(s.total)
      channelTotals.woocommerce_count += 1
    }
  }

  return { rows, totals: { ...totals, ...onlineTotals, ...channelTotals }, tenantIds: [...tenantIds] }
}
