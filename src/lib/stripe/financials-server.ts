/**
 * Reads the shop's Stripe money: balance, deposits (payouts) and the
 * transactions in them — on the account its card payments land in
 * (`stripeTarget`: its own key, or its Connect account). Nothing is stored.
 *
 * EVERY function here is called only after `requirePermission(tenantId,
 * 'reports.stripe')`; the lookups into Sol Jewelry Suite use the service role filtered
 * to that shop.
 *
 * 'platform' mode is refused: that account is RMS's own and holds other
 * shops' money too, so it is never shown to a shop.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { stripeTarget, type StripeTarget } from './terminal'
import { encodeForm, stripeFetch, type StripeFormBody } from './http'
import {
  depositRow,
  depositTotals,
  type DepositDayRow,
  txnRow,
  usdOf,
  type BalanceSummary,
  type DepositDetail,
  type Page,
  type TxnFilter,
  type SolPawnLink,
  type StripeBalanceTxn,
  type StripePayout,
  type TxnRow,
} from './financials'

export const FINANCIALS_PAGE_SIZE = 50
/** A deposit's transactions are read in pages of 100, at most this many pages. */
const DEPOSIT_MAX_PAGES = 30

export type FinancialsAccount =
  | { ok: true; target: StripeTarget; label: 'own' | 'connect' }
  | { ok: false; error: 'not_connected' | 'platform' }

export async function financialsAccount(tenantId: string): Promise<FinancialsAccount> {
  let target: StripeTarget
  try {
    target = await stripeTarget(tenantId)
  } catch {
    return { ok: false, error: 'not_connected' }
  }
  if (target.mode === 'platform') return { ok: false, error: 'platform' }
  return { ok: true, target, label: target.mode === 'own_key' ? 'own' : 'connect' }
}

type List<T> = { data: T[]; has_more: boolean }

function get<T>(target: StripeTarget, path: string, query: StripeFormBody): Promise<T> {
  const qs = encodeForm(query)
  return stripeFetch<T>(`${path}${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    accountId: target.accountId,
    apiKey: target.apiKey,
  })
}

// A charge carries its PaymentIntent and card; a refund carries its
// PaymentIntent too, so one level is enough.
const EXPAND_SOURCE: StripeFormBody = { 'expand[0]': 'data.source' }

export async function loadBalance(target: StripeTarget): Promise<BalanceSummary> {
  const [bal, transit] = await Promise.all([
    get<{ available: Array<{ amount: number; currency: string }>; pending: Array<{ amount: number; currency: string }> }>(
      target,
      '/balance',
      {},
    ),
    get<List<StripePayout>>(target, '/payouts', { status: 'in_transit', limit: 20 }),
  ])
  const arrivals = transit.data.map((p) => p.arrival_date).sort((a, b) => a - b)
  return {
    available: usdOf(bal.available),
    pending: usdOf(bal.pending),
    inTransit: usdOf(transit.data),
    nextArrival: arrivals.length ? new Date(arrivals[0] * 1000).toISOString().slice(0, 10) : null,
  }
}

/** Stripe's date filter for [fromIso, toExclusiveIso). */
function rangeQuery(field: string, fromIso: string, toExclusiveIso: string): StripeFormBody {
  return {
    [`${field}[gte]`]: Math.floor(Date.parse(fromIso) / 1000),
    [`${field}[lt]`]: Math.floor(Date.parse(toExclusiveIso) / 1000),
  }
}

/** A month of daily deposits per page: each one also reads its transactions. */
export const DEPOSITS_PAGE_SIZE = 31
/** How many deposits read their transactions at the same time. */
const DEPOSIT_TOTALS_PARALLEL = 6

/**
 * Deposits that reach the bank in the range, newest first, ONE ROW PER
 * DEPOSIT (Stripe pays out once a day) with what it is made of — sales,
 * refunds, fees, net — like Lightspeed Payments' payouts list.
 */
export async function listDeposits(
  target: StripeTarget,
  args: { fromIso: string; toExclusiveIso: string; after?: string | null },
): Promise<Page<DepositDayRow>> {
  const res = await get<List<StripePayout>>(target, '/payouts', {
    limit: DEPOSITS_PAGE_SIZE,
    ...rangeQuery('arrival_date', args.fromIso, args.toExclusiveIso),
    starting_after: args.after || undefined,
    'expand[0]': 'data.destination',
  })
  const rows: DepositDayRow[] = new Array(res.data.length)
  let next = 0
  async function worker() {
    while (next < res.data.length) {
      const i = next++
      const p = res.data[i]
      if (p.automatic === false) {
        rows[i] = { ...depositRow(p), totals: null, truncated: false }
        continue
      }
      const { rows: txns, truncated } = await payoutTxns(target, p.id, false)
      rows[i] = { ...depositRow(p), totals: depositTotals(txns), truncated }
    }
  }
  await Promise.all(Array.from({ length: Math.min(DEPOSIT_TOTALS_PARALLEL, res.data.length) }, worker))
  return { rows, hasMore: res.has_more, lastId: res.data.at(-1)?.id ?? null }
}

/** Every transaction a payout carried (automatic payouts only). */
async function payoutTxns(
  target: StripeTarget,
  payoutId: string,
  withSource: boolean,
): Promise<{ rows: TxnRow[]; truncated: boolean }> {
  const rows: TxnRow[] = []
  let after: string | undefined
  for (let page = 0; page < DEPOSIT_MAX_PAGES; page++) {
    const res = await get<List<StripeBalanceTxn>>(target, '/balance_transactions', {
      payout: payoutId,
      limit: 100,
      starting_after: after,
      ...(withSource ? EXPAND_SOURCE : {}),
    })
    rows.push(...res.data.map(txnRow))
    if (!res.has_more || res.data.length === 0) return { rows, truncated: false }
    after = res.data[res.data.length - 1].id
  }
  return { rows, truncated: true }
}

/** Money that moved in the range, newest first. */
export async function listTransactions(
  target: StripeTarget,
  args: { fromIso: string; toExclusiveIso: string; after?: string | null; filter: TxnFilter },
): Promise<Page<TxnRow>> {
  const res = await get<List<StripeBalanceTxn>>(target, '/balance_transactions', {
    limit: FINANCIALS_PAGE_SIZE,
    ...rangeQuery('created', args.fromIso, args.toExclusiveIso),
    starting_after: args.after || undefined,
    type: args.filter === 'all' ? undefined : args.filter,
    ...EXPAND_SOURCE,
  })
  return { rows: res.data.map(txnRow), hasMore: res.has_more, lastId: res.data.at(-1)?.id ?? null }
}

export async function loadDeposit(target: StripeTarget, payoutId: string): Promise<DepositDetail> {
  const payout = await get<StripePayout>(target, `/payouts/${encodeURIComponent(payoutId)}`, {
    'expand[0]': 'destination',
  })
  const deposit = depositRow(payout)
  if (payout.automatic === false) return { deposit, rows: [], manual: true, truncated: false }

  const { rows, truncated } = await payoutTxns(target, payoutId, true)
  return { deposit, rows, manual: false, truncated }
}

/**
 * Where each PaymentIntent is in Sol Jewelry Suite: the sale, layaway, pawn ticket or
 * online order it paid. Read from the rows that recorded it (the shop's own,
 * service role after the permission check). Unknown = not made in Sol Jewelry Suite
 * (Dashboard, Lightspeed, …) — shown without a link.
 */
export async function linkPaymentIntents(tenantId: string, piIds: ReadonlyArray<string>): Promise<Record<string, SolPawnLink>> {
  const ids = [...new Set(piIds.filter(Boolean))]
  const out: Record<string, SolPawnLink> = {}
  if (ids.length === 0) return out
  const admin = createAdminClient()

  const [sales, lays, readers, links, orders] = await Promise.all([
    admin
      .from('sale_payments')
      .select('stripe_payment_intent_id, sale_id, sale:sales(sale_number)')
      .eq('tenant_id', tenantId)
      .in('stripe_payment_intent_id', ids),
    admin
      .from('layaway_payments')
      .select('stripe_payment_intent_id, layaway_id, layaway:layaways!layaway_id(layaway_number)')
      .eq('tenant_id', tenantId)
      .in('stripe_payment_intent_id', ids),
    admin
      .from('reader_charges')
      .select('stripe_payment_intent_id, kind, loan_id, layaway_id, booked_payment_group_id')
      .eq('tenant_id', tenantId)
      .in('stripe_payment_intent_id', ids),
    admin
      .from('stripe_payment_links')
      .select('stripe_payment_intent_id, source_kind, source_id')
      .eq('tenant_id', tenantId)
      .in('stripe_payment_intent_id', ids),
    admin
      .from('online_orders')
      .select('stripe_payment_intent_id, id, order_number')
      .eq('tenant_id', tenantId)
      .in('stripe_payment_intent_id', ids),
  ])
  for (const r of [sales, lays, readers, links, orders]) if (r.error) throw new Error(`stripe_link_lookup_failed: ${r.error.message}`)

  // Pawn tickets: one ticket (reader / pay link) or a Pay together visit.
  const loanIds = new Set<string>()
  for (const r of readers.data ?? []) if (r.loan_id) loanIds.add(r.loan_id)
  for (const l of links.data ?? []) if (l.source_kind === 'loan_payoff') loanIds.add(l.source_id)
  const groupIds = (readers.data ?? []).map((r) => r.booked_payment_group_id).filter((g): g is string => !!g)
  const groupLoans = new Map<string, string[]>()
  if (groupIds.length) {
    const { data, error } = await admin
      .from('loan_events')
      .select('payment_group_id, loan_id')
      .eq('tenant_id', tenantId)
      .in('payment_group_id', groupIds)
    if (error) throw new Error(`stripe_link_lookup_failed: ${error.message}`)
    for (const e of data ?? []) {
      if (!e.payment_group_id) continue
      loanIds.add(e.loan_id)
      const list = groupLoans.get(e.payment_group_id) ?? []
      if (!list.includes(e.loan_id)) list.push(e.loan_id)
      groupLoans.set(e.payment_group_id, list)
    }
  }
  const tickets = new Map<string, string>()
  if (loanIds.size) {
    const { data, error } = await admin.from('loans').select('id, ticket_number').eq('tenant_id', tenantId).in('id', [...loanIds])
    if (error) throw new Error(`stripe_link_lookup_failed: ${error.message}`)
    for (const l of data ?? []) tickets.set(l.id, l.ticket_number ?? '')
  }
  const linkLayIds = (links.data ?? []).filter((l) => l.source_kind === 'layaway_payment').map((l) => l.source_id)
  const layNumbers = new Map<string, string>()
  if (linkLayIds.length) {
    const { data, error } = await admin.from('layaways').select('id, layaway_number').eq('tenant_id', tenantId).in('id', linkLayIds)
    if (error) throw new Error(`stripe_link_lookup_failed: ${error.message}`)
    for (const l of data ?? []) layNumbers.set(l.id, l.layaway_number ?? '')
  }

  const loanLink = (loanList: string[]): SolPawnLink | null =>
    loanList.length
      ? { kind: 'loan', href: `/pawn/${loanList[0]}`, label: loanList.map((id) => tickets.get(id) || '—').join(', ') }
      : null

  // Most specific first: a layaway payment also has its sale_payments row.
  for (const s of sales.data ?? []) {
    if (!s.stripe_payment_intent_id) continue
    const num = (s.sale as unknown as { sale_number: string | null } | null)?.sale_number ?? '—'
    out[s.stripe_payment_intent_id] = { kind: 'sale', href: `/pos/sales/${s.sale_id}`, label: num }
  }
  for (const o of orders.data ?? []) {
    if (!o.stripe_payment_intent_id) continue
    out[o.stripe_payment_intent_id] = { kind: 'order', href: `/pos/online-orders/${o.id}`, label: o.order_number ?? '—' }
  }
  const layByPi = new Map<string, Array<{ id: string; number: string }>>()
  for (const l of lays.data ?? []) {
    if (!l.stripe_payment_intent_id) continue
    const list = layByPi.get(l.stripe_payment_intent_id) ?? []
    const number = (l.layaway as unknown as { layaway_number: string | null } | null)?.layaway_number ?? '—'
    if (!list.some((x) => x.id === l.layaway_id)) list.push({ id: l.layaway_id, number })
    layByPi.set(l.stripe_payment_intent_id, list)
  }
  for (const [pi, list] of layByPi) {
    out[pi] = { kind: 'layaway', href: `/pos/layaways/${list[0].id}`, label: list.map((x) => x.number).join(', ') }
  }
  for (const l of links.data ?? []) {
    if (!l.stripe_payment_intent_id || out[l.stripe_payment_intent_id]) continue
    if (l.source_kind === 'loan_payoff') {
      const link = loanLink([l.source_id])
      if (link) out[l.stripe_payment_intent_id] = link
    } else if (l.source_kind === 'layaway_payment') {
      out[l.stripe_payment_intent_id] = {
        kind: 'layaway',
        href: `/pos/layaways/${l.source_id}`,
        label: layNumbers.get(l.source_id) || '—',
      }
    }
  }
  for (const r of readers.data ?? []) {
    if (!r.stripe_payment_intent_id || out[r.stripe_payment_intent_id]) continue
    const list = r.loan_id ? [r.loan_id] : r.booked_payment_group_id ? groupLoans.get(r.booked_payment_group_id) ?? [] : []
    const link = loanLink(list)
    if (link) out[r.stripe_payment_intent_id] = link
    else if (r.layaway_id) out[r.stripe_payment_intent_id] = { kind: 'layaway', href: `/pos/layaways/${r.layaway_id}`, label: '—' }
  }
  return out
}

/** At most this many pages of 100 for a range total. */
const RANGE_MAX_PAGES = 30

/**
 * EVERY transaction in [fromIso, toExclusiveIso) — for totals and the
 * pending-by-day list, never shown row by row. `truncated` = more than
 * RANGE_MAX_PAGES pages (the totals then say so).
 */
export async function allTransactions(
  target: StripeTarget,
  args: { fromIso: string; toExclusiveIso: string },
): Promise<{ rows: TxnRow[]; truncated: boolean }> {
  const rows: TxnRow[] = []
  let after: string | undefined
  for (let page = 0; page < RANGE_MAX_PAGES; page++) {
    const res = await get<List<StripeBalanceTxn>>(target, '/balance_transactions', {
      limit: 100,
      ...rangeQuery('created', args.fromIso, args.toExclusiveIso),
      starting_after: after,
    })
    rows.push(...res.data.map(txnRow))
    if (!res.has_more || res.data.length === 0) return { rows, truncated: false }
    after = res.data[res.data.length - 1].id
  }
  return { rows, truncated: true }
}

/** Stripe holds a card payment a few days (longer on a new account): look this far back for pending money. */
const PENDING_LOOKBACK_DAYS = 35

/** The transactions of the last PENDING_LOOKBACK_DAYS days (for "Not deposited yet"). */
export function recentTransactions(target: StripeTarget, now: Date = new Date()) {
  return allTransactions(target, {
    fromIso: new Date(now.getTime() - PENDING_LOOKBACK_DAYS * 86_400_000).toISOString(),
    toExclusiveIso: new Date(now.getTime() + 86_400_000).toISOString(),
  })
}
