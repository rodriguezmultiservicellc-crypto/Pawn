import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows } from '@/lib/reports/all-rows'
import { buildRange, reportBounds } from '@/lib/reports/range'
import { addPeriods, priorRange, ZERO_PERIOD, type PeriodValues } from './compare'
import { countedSales, loanEventTotals, openPawnBook, pawnsWritten } from './queries'
import type { PortfolioStore } from './scope'

/**
 * The side-by-side report (/reports/cross-shop): every store the person runs
 * (loadPortfolioScope), the chosen dates read in EACH store's own timezone,
 * the same-length period just before, and today's open pawn book. Admin
 * client — the caller resolved the store list from the person's own
 * memberships first.
 */

export type StoreRollupRow = {
  id: string
  name: string
  current: PeriodValues
  prior: PeriodValues
  openLoans: number
  principalOut: number
}

const n = (v: number | string | null | undefined) => Number(v ?? 0) || 0

async function periodValues(tenantId: string, timezone: string, from: string, to: string): Promise<PeriodValues> {
  const admin = createAdminClient()
  const { fromIso, toExclusiveIso } = reportBounds({ from, to, timezone })
  const [sales, events, pawns, buys, repairs, sold] = await Promise.all([
    countedSales(admin, tenantId, fromIso, toExclusiveIso),
    loanEventTotals(admin, tenantId, fromIso, toExclusiveIso),
    pawnsWritten(admin, tenantId, fromIso, toExclusiveIso),
    allRows<{ amount: number | string }>('buy_payouts', (f, t) =>
      admin
        .from('buy_payouts')
        .select('amount')
        .eq('tenant_id', tenantId)
        .gte('paid_at', fromIso)
        .lt('paid_at', toExclusiveIso)
        .order('id')
        .range(f, t),
    ),
    admin
      .from('repair_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .gte('created_at', fromIso)
      .lt('created_at', toExclusiveIso),
    admin
      .from('inventory_items')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .eq('status', 'sold')
      .gte('sold_at', fromIso)
      .lt('sold_at', toExclusiveIso),
  ])
  return {
    salesNet: sales.reduce((s, x) => s + x.net, 0),
    salesCount: sales.length,
    interest: events.interest,
    pawnsCount: pawns.count,
    pawnsPrincipal: pawns.principal,
    redemptions: events.redemptions,
    forfeitures: events.forfeitures,
    buysCount: buys.length,
    buysPaid: buys.reduce((s, b) => s + n(b.amount), 0),
    repairsOpened: repairs.count ?? 0,
    piecesSold: sold.count ?? 0,
  }
}

export async function loadStoreRollup(
  stores: PortfolioStore[],
  from: string,
  to: string,
): Promise<{ rows: StoreRollupRow[]; total: Omit<StoreRollupRow, 'id' | 'name'>; prior: { from: string; to: string } }> {
  const prior = priorRange(from, to)
  const admin = createAdminClient()
  const rows = await Promise.all(
    stores.map(async (s): Promise<StoreRollupRow> => {
      const [current, before, book] = await Promise.all([
        periodValues(s.id, s.timezone, from, to),
        periodValues(s.id, s.timezone, prior.from, prior.to),
        openPawnBook(admin, s.id),
      ])
      return { id: s.id, name: s.name, current, prior: before, ...book }
    }),
  )
  const total = rows.reduce(
    (acc, r) => ({
      current: addPeriods(acc.current, r.current),
      prior: addPeriods(acc.prior, r.prior),
      openLoans: acc.openLoans + r.openLoans,
      principalOut: acc.principalOut + r.principalOut,
    }),
    { current: ZERO_PERIOD, prior: ZERO_PERIOD, openLoans: 0, principalOut: 0 },
  )
  return { rows, total, prior }
}

/** The page's and the exports' range: calendar days from ?from / ?to, defaults from the first store's today (last 30 days). */
export function rollupRange(stores: PortfolioStore[], from: string | null | undefined, to: string | null | undefined) {
  return buildRange({ from, to, timezone: stores[0]?.timezone ?? 'America/New_York', defaultFromDays: -29, defaultToDays: 0 })
}
