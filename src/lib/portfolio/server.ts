import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows } from '@/lib/reports/all-rows'
import { reportBounds, reportToday } from '@/lib/reports/range'
import { periodDates, portfolioStores, type PortfolioStore, type TenantLite } from './scope'
import { countedSales, loanEventTotals, openPawnBook, pawnsWritten } from './queries'

/**
 * /all-stores reads (the multi-store dashboard). Every read is the admin
 * client AFTER the scope is resolved from the caller's OWN memberships
 * (`loadPortfolioScope(userId)` with the userId from getCtx) — the active
 * store cookie is never trusted for which stores are shown, and only the
 * ids it returns are ever queried.
 */

export async function loadPortfolioScope(userId: string): Promise<PortfolioStore[]> {
  const admin = createAdminClient()
  const { data: memberships } = await admin
    .from('user_tenants')
    .select('tenant_id, role')
    .eq('user_id', userId)
    .eq('is_active', true)
    .in('role', ['owner', 'manager', 'chain_admin'])
  const ids = (memberships ?? []).map((m) => m.tenant_id)
  if (!ids.length) return []

  const cols = 'id, name, dba, tenant_type, parent_tenant_id, is_active, timezone'
  const [{ data: direct }, { data: children }] = await Promise.all([
    admin.from('tenants').select(cols).in('id', ids),
    // Branches of any HQ the person is chain_admin at.
    admin.from('tenants').select(cols).in('parent_tenant_id', ids),
  ])
  return portfolioStores(memberships ?? [], [...(direct ?? []), ...(children ?? [])] as TenantLite[])
}

export type StoreSnapshot = {
  id: string
  name: string
  access: PortfolioStore['access']
  today: string
  salesToday: number
  salesMonth: number
  salesYear: number
  salesCountMonth: number
  pawnsMonth: number
  pawnsMonthPrincipal: number
  interestMonth: number
  openLoans: number
  principalOut: number
  openRepairs: number
  activeLayaways: number
  layawayBalance: number
  availableItems: number
}

const n = (v: number | string | null | undefined) => Number(v ?? 0) || 0

/** One store's numbers, each window in the store's own timezone. */
export async function loadStoreSnapshot(store: PortfolioStore, now = new Date()): Promise<StoreSnapshot> {
  const admin = createAdminClient()
  const tz = store.timezone
  const p = periodDates(reportToday({ timezone: tz }, now))
  const year = reportBounds({ from: p.yearStart, to: p.today, timezone: tz })
  const month = reportBounds({ from: p.monthStart, to: p.today, timezone: tz })
  const day = reportBounds({ from: p.today, to: p.today, timezone: tz })
  const id = store.id

  const [sales, book, events, pawns, repairs, layaways, items] = await Promise.all([
    countedSales(admin, id, year.fromIso, year.toExclusiveIso),
    openPawnBook(admin, id),
    loanEventTotals(admin, id, month.fromIso, month.toExclusiveIso),
    pawnsWritten(admin, id, month.fromIso, month.toExclusiveIso),
    admin
      .from('repair_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', id)
      .is('deleted_at', null)
      .not('status', 'in', '("picked_up","abandoned","voided")'),
    allRows<{ balance_remaining: number | string }>('layaways', (from, to) =>
      admin
        .from('layaways')
        .select('balance_remaining')
        .eq('tenant_id', id)
        .is('deleted_at', null)
        .eq('status', 'active')
        .order('id')
        .range(from, to),
    ),
    admin
      .from('inventory_items')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', id)
      .is('deleted_at', null)
      .eq('status', 'available'),
  ])

  let salesToday = 0
  let salesMonth = 0
  let salesYear = 0
  let salesCountMonth = 0
  const monthStart = Date.parse(month.fromIso)
  const dayStart = Date.parse(day.fromIso)
  for (const s of sales) {
    const at = Date.parse(s.at)
    salesYear += s.net
    if (at >= monthStart) {
      salesMonth += s.net
      salesCountMonth++
    }
    if (at >= dayStart) salesToday += s.net
  }

  return {
    id,
    name: store.name,
    access: store.access,
    today: p.today,
    salesToday,
    salesMonth,
    salesYear,
    salesCountMonth,
    pawnsMonth: pawns.count,
    pawnsMonthPrincipal: pawns.principal,
    interestMonth: events.interest,
    openLoans: book.openLoans,
    principalOut: book.principalOut,
    openRepairs: repairs.count ?? 0,
    activeLayaways: layaways.length,
    layawayBalance: layaways.reduce((s, l) => s + n(l.balance_remaining), 0),
    availableItems: items.count ?? 0,
  }
}
