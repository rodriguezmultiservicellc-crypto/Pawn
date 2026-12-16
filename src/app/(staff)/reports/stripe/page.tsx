import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { shopReportRange } from '@/lib/reports/shop-range'
import { reportBounds } from '@/lib/reports/range'
import {
  recentTransactions,
  allTransactions,
  financialsAccount,
  linkPaymentIntents,
  listDeposits,
  listTransactions,
  loadBalance,
} from '@/lib/stripe/financials-server'
import {
  moneyTotals,
  pendingByDay,
  type BalanceSummary,
  type DepositDayRow,
  type MoneyTotals,
  type Page,
  type PendingDay,
  type SolPawnLink,
  type TxnFilter,
  type TxnRow,
} from '@/lib/stripe/financials'
import StripeFinancialsContent from './content'

export const dynamic = 'force-dynamic'

type SearchParams = Promise<{ tab?: string; from?: string; to?: string; after?: string; type?: string }>

/**
 * /reports/stripe — the shop's Stripe money, like Lightspeed Payments:
 * balance, Deposits (payouts to the bank) and Transactions (charges, refunds,
 * fees), each payment linked to what it paid in Sol Jewelry Suite. Read live from
 * Stripe; nothing stored. Permission 'reports.stripe' (owner by default).
 */
export default async function StripeFinancialsPage(props: { searchParams: SearchParams }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('reports.stripe')) redirect('/reports')
  await requirePermission(ctx.tenantId, 'reports.stripe')

  const params = await props.searchParams
  const tab: 'deposits' | 'transactions' = params.tab === 'transactions' ? 'transactions' : 'deposits'
  const filter: TxnFilter = params.type === 'charge' || params.type === 'refund' ? params.type : 'all'
  const after = params.after && /^[a-z]+_[A-Za-z0-9]+$/.test(params.after) ? params.after : null
  const range = await shopReportRange({
    supabase: ctx.supabase,
    tenantId: ctx.tenantId,
    from: params.from,
    to: params.to,
    defaultFromDays: -30,
    defaultToDays: tab === 'deposits' ? 7 : 0,
  })

  const account = await financialsAccount(ctx.tenantId)
  if (!account.ok) {
    return <StripeFinancialsContent state={{ kind: 'unavailable', reason: account.error }} />
  }

  const { fromIso, toExclusiveIso } = reportBounds(range)
  let balance: BalanceSummary
  let deposits: Page<DepositDayRow> | null = null
  let txns: Page<TxnRow> | null = null
  let links: Record<string, SolPawnLink> = {}
  let pending: PendingDay[] = []
  let totals: (MoneyTotals & { truncated: boolean }) | null = null
  try {
    let all: Awaited<ReturnType<typeof allTransactions>>
    ;[balance, deposits, txns, all] = await Promise.all([
      loadBalance(account.target),
      tab === 'deposits' ? listDeposits(account.target, { fromIso, toExclusiveIso, after }) : Promise.resolve(null),
      tab === 'transactions'
        ? listTransactions(account.target, { fromIso, toExclusiveIso, after, filter })
        : Promise.resolve(null),
      // Deposits: what is not deposited yet, by day. Transactions: the range's totals.
      tab === 'deposits'
        ? recentTransactions(account.target)
        : allTransactions(account.target, { fromIso, toExclusiveIso }),
    ])
    if (tab === 'deposits') pending = pendingByDay(all.rows, range.timezone)
    else {
      const kept = filter === 'all' ? all.rows : all.rows.filter((x) => x.kind === filter)
      totals = { ...moneyTotals(kept), truncated: all.truncated }
    }
    if (txns) links = await linkPaymentIntents(ctx.tenantId, txns.rows.map((r) => r.paymentIntentId ?? ''))
  } catch (e) {
    console.error('[reports/stripe]', e)
    return (
      <StripeFinancialsContent
        state={{ kind: 'error', message: e instanceof Error ? e.message : String(e) }}
      />
    )
  }

  return (
    <StripeFinancialsContent
      state={{
        kind: 'ready',
        account: account.label,
        timezone: range.timezone,
        tab,
        filter,
        from: range.from,
        to: range.to,
        after,
        balance,
        deposits,
        txns,
        links,
        pending,
        totals,
      }}
    />
  )
}
