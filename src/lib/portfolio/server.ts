import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows } from '@/lib/reports/all-rows'
import { reportBounds, reportToday } from '@/lib/reports/range'
import { periodDates, portfolioStores, type PortfolioStore, type TenantLite } from './scope'

/**
 * /all-stores reads (the multi-store dashboard). Every read is the admin
 * client AFTER the scope is resolved from the caller's OWN memberships
 * (`loadPortfolioScope(userId)` with the userId from getCtx) — the active
 * store cookie is never trusted for which stores are shown, and only the
 * ids it returns are ever queried.
 */

const OPEN_LOAN = ['active', 'extended', 'partial_paid'] as const
const COUNTED_SALE = ['completed', 'partial_returned', 'fully_returned'] as const
const CLOSED_REPAIR = '("picked_up","abandoned","voided")'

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

  const [sales, openLoans, paidOnOpen, interest, pawns, repairs, layaways, items] = await Promise.all([
    allRows<{ total: number | string; returned_total: number | string | null; completed_at: string }>('sales', (from, to) =>
      admin
        .from('sales')
        .select('total, returned_total, completed_at')
        .eq('tenant_id', id)
        .is('deleted_at', null)
        .in('status', [...COUNTED_SALE])
        .gte('completed_at', year.fromIso)
        .lt('completed_at', year.toExclusiveIso)
        .order('id')
        .range(from, to),
    ),
    allRows<{ principal: number | string }>('loans', (from, to) =>
      admin
        .from('loans')
        .select('principal')
        .eq('tenant_id', id)
        .is('deleted_at', null)
        .in('status', [...OPEN_LOAN])
        .order('id')
        .range(from, to),
    ),
    // Principal already paid back on the open loans (reversal rows carry
    // negative money, so adding the raw rows nets a voided payment out).
    allRows<{ principal_paid: number | string | null }>('loan_events', (from, to) =>
      admin
        .from('loan_events')
        .select('principal_paid, loans!inner(status, deleted_at)')
        .eq('tenant_id', id)
        .in('loans.status', [...OPEN_LOAN])
        .is('loans.deleted_at', null)
        .order('id')
        .range(from, to),
    ),
    // Interest earned this month: every interest_paid row, never filtered to
    // > 0 (a refund of unused interest is a negative row — rule 18).
    allRows<{ interest_paid: number | string | null }>('loan_events', (from, to) =>
      admin
        .from('loan_events')
        .select('interest_paid')
        .eq('tenant_id', id)
        .gte('occurred_at', month.fromIso)
        .lt('occurred_at', month.toExclusiveIso)
        .order('id')
        .range(from, to),
    ),
    // Pawns written in Sol Pawn this month (imported tickets are history).
    allRows<{ principal: number | string }>('loans', (from, to) =>
      admin
        .from('loans')
        .select('principal')
        .eq('tenant_id', id)
        .is('deleted_at', null)
        .is('legacy_ref', null)
        .neq('status', 'voided')
        .gte('created_at', month.fromIso)
        .lt('created_at', month.toExclusiveIso)
        .order('id')
        .range(from, to),
    ),
    admin
      .from('repair_tickets')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', id)
      .is('deleted_at', null)
      .not('status', 'in', CLOSED_REPAIR),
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
  for (const s of sales) {
    const net = n(s.total) - n(s.returned_total)
    const at = Date.parse(s.completed_at)
    salesYear += net
    if (at >= Date.parse(month.fromIso)) {
      salesMonth += net
      salesCountMonth++
    }
    if (at >= Date.parse(day.fromIso)) salesToday += net
  }

  const principalLent = openLoans.reduce((s, l) => s + n(l.principal), 0)
  const principalPaid = paidOnOpen.reduce((s, e) => s + n(e.principal_paid), 0)

  return {
    id,
    name: store.name,
    access: store.access,
    today: p.today,
    salesToday,
    salesMonth,
    salesYear,
    salesCountMonth,
    pawnsMonth: pawns.length,
    pawnsMonthPrincipal: pawns.reduce((s, l) => s + n(l.principal), 0),
    interestMonth: interest.reduce((s, e) => s + n(e.interest_paid), 0),
    openLoans: openLoans.length,
    principalOut: Math.max(0, principalLent - principalPaid),
    openRepairs: repairs.count ?? 0,
    activeLayaways: layaways.length,
    layawayBalance: layaways.reduce((s, l) => s + n(l.balance_remaining), 0),
    availableItems: items.count ?? 0,
  }
}
