import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { allRows } from '@/lib/reports/all-rows'

/**
 * The store-level reads behind /all-stores and the side-by-side report —
 * ONE way to count each thing, every list paged past 1,000 rows (rule 22).
 * Callers pass the admin client AFTER loadPortfolioScope() decided which
 * store ids the person may see, and timestamp bounds already in that
 * store's timezone (reportBounds).
 */

type Db = SupabaseClient<Database>
const n = (v: number | string | null | undefined) => Number(v ?? 0) || 0

export const OPEN_LOAN = ['active', 'extended', 'partial_paid'] as const
const COUNTED_SALE = ['completed', 'partial_returned', 'fully_returned'] as const

/** Completed sales in [fromIso, toIso): net of returns, with when. */
export async function countedSales(db: Db, tenantId: string, fromIso: string, toIso: string) {
  const rows = await allRows<{ total: number | string; returned_total: number | string | null; completed_at: string }>(
    'sales',
    (from, to) =>
      db
        .from('sales')
        .select('total, returned_total, completed_at')
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .in('status', [...COUNTED_SALE])
        .gte('completed_at', fromIso)
        .lt('completed_at', toIso)
        .order('id')
        .range(from, to),
  )
  return rows.map((s) => ({ net: n(s.total) - n(s.returned_total), at: s.completed_at }))
}

/** Open pawns now: how many, and principal still out (lent − principal paid back). */
export async function openPawnBook(db: Db, tenantId: string) {
  const [loans, paid] = await Promise.all([
    allRows<{ principal: number | string }>('loans', (from, to) =>
      db
        .from('loans')
        .select('principal')
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .in('status', [...OPEN_LOAN])
        .order('id')
        .range(from, to),
    ),
    // Reversal rows carry negative money, so adding raw rows nets a voided payment out.
    allRows<{ principal_paid: number | string | null }>('loan_events', (from, to) =>
      db
        .from('loan_events')
        .select('principal_paid, loans!inner(status, deleted_at)')
        .eq('tenant_id', tenantId)
        .in('loans.status', [...OPEN_LOAN])
        .is('loans.deleted_at', null)
        .order('id')
        .range(from, to),
    ),
  ])
  const lent = loans.reduce((s, l) => s + n(l.principal), 0)
  const back = paid.reduce((s, e) => s + n(e.principal_paid), 0)
  return { openLoans: loans.length, principalOut: Math.max(0, lent - back) }
}

/**
 * Loan events in [fromIso, toIso): interest earned (every interest_paid row,
 * never filtered to > 0 — a refund of unused interest is negative, rule 18)
 * and how many tickets were redeemed / forfeited.
 */
export async function loanEventTotals(db: Db, tenantId: string, fromIso: string, toIso: string) {
  const rows = await allRows<{ event_type: string; interest_paid: number | string | null; reverses_event_id: string | null }>(
    'loan_events',
    (from, to) =>
      db
        .from('loan_events')
        .select('event_type, interest_paid, reverses_event_id')
        .eq('tenant_id', tenantId)
        .gte('occurred_at', fromIso)
        .lt('occurred_at', toIso)
        .order('id')
        .range(from, to),
  )
  let interest = 0
  let redemptions = 0
  let forfeitures = 0
  for (const e of rows) {
    interest += n(e.interest_paid)
    if (e.reverses_event_id) continue
    if (e.event_type === 'redemption') redemptions++
    else if (e.event_type === 'forfeiture') forfeitures++
  }
  return { interest, redemptions, forfeitures }
}

/** Pawn tickets written in Sol Jewelry Suite in [fromIso, toIso) (imported tickets are history). */
export async function pawnsWritten(db: Db, tenantId: string, fromIso: string, toIso: string) {
  const rows = await allRows<{ principal: number | string }>('loans', (from, to) =>
    db
      .from('loans')
      .select('principal')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .is('legacy_ref', null)
      .neq('status', 'voided')
      .gte('created_at', fromIso)
      .lt('created_at', toIso)
      .order('id')
      .range(from, to),
  )
  return { count: rows.length, principal: rows.reduce((s, l) => s + n(l.principal), 0) }
}
