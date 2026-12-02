/**
 * Police hold on a pawn ticket (patches/0157). loan_police_holds has RLS on
 * with NO policy: read here with the admin client — callers have already
 * shown the ticket to a staff member of this shop. A DB trigger refuses
 * redeeming or pulling (forfeiting) a held ticket; these reads let the app
 * say so first.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'

/** Who may place a hold, and who may release one. */
export const POLICE_HOLD_ROLES = ['owner', 'chain_admin', 'manager', 'pawn_clerk'] as const
export const POLICE_RELEASE_ROLES = ['owner', 'chain_admin', 'manager'] as const

export type PoliceHold = {
  id: string
  agency: string
  badge: string
  officer: string | null
  caseNumber: string | null
  notes: string | null
  itemId: string | null
  placedAt: string
  releasedAt: string | null
  releaseReason: string | null
}

export async function loadPoliceHolds(tenantId: string, loanId: string): Promise<PoliceHold[]> {
  const { data } = await createAdminClient()
    .from('loan_police_holds')
    .select('id, agency, badge_number, officer_name, case_number, notes, collateral_item_id, placed_at, released_at, release_reason')
    .eq('tenant_id', tenantId)
    .eq('loan_id', loanId)
    .order('placed_at', { ascending: false })
  return (data ?? []).map((h) => ({
    id: h.id,
    agency: h.agency,
    badge: h.badge_number,
    officer: h.officer_name,
    caseNumber: h.case_number,
    notes: h.notes,
    itemId: h.collateral_item_id,
    placedAt: h.placed_at,
    releasedAt: h.released_at,
    releaseReason: h.release_reason,
  }))
}

export type PoliceHoldReportRow = PoliceHold & {
  loanId: string
  ticketNumber: string
  customer: string
  item: string | null
}

/**
 * Holds for the Police report: placed between `fromIso` (inclusive) and
 * `toExclusiveIso`, plus every hold still active whenever it was placed.
 * Newest first. Caller has checked the staff role.
 */
export async function loadPoliceHoldsReport(
  tenantId: string,
  bounds: { fromIso: string; toExclusiveIso: string },
): Promise<PoliceHoldReportRow[]> {
  const admin = createAdminClient()
  const cols =
    'id, loan_id, agency, badge_number, officer_name, case_number, notes, collateral_item_id, placed_at, released_at, release_reason'
  const [{ data: inRange }, { data: open }] = await Promise.all([
    admin.from('loan_police_holds').select(cols).eq('tenant_id', tenantId)
      .gte('placed_at', bounds.fromIso).lt('placed_at', bounds.toExclusiveIso),
    admin.from('loan_police_holds').select(cols).eq('tenant_id', tenantId).is('released_at', null),
  ])
  const byId = new Map<string, NonNullable<typeof inRange>[number]>()
  for (const h of [...(inRange ?? []), ...(open ?? [])]) byId.set(h.id, h)
  const holds = [...byId.values()].sort((a, b) => b.placed_at.localeCompare(a.placed_at))
  if (holds.length === 0) return []

  const loanIds = [...new Set(holds.map((h) => h.loan_id))]
  const itemIds = holds.map((h) => h.collateral_item_id).filter((x): x is string => !!x)
  const [{ data: loans }, { data: items }] = await Promise.all([
    // This shop's rows only: the admin client is not held back by RLS.
    admin.from('loans').select('id, ticket_number, customer:customers(first_name, last_name)')
      .eq('tenant_id', tenantId).in('id', loanIds),
    itemIds.length
      ? admin.from('loan_collateral_items').select('id, description').eq('tenant_id', tenantId).in('id', itemIds)
      : Promise.resolve({ data: [] as Array<{ id: string; description: string }> }),
  ])
  const loanById = new Map((loans ?? []).map((l) => [l.id, l]))
  const itemById = new Map((items ?? []).map((i) => [i.id, i.description]))
  return holds.map((h) => {
    const l = loanById.get(h.loan_id)
    const c = l?.customer as { first_name: string; last_name: string } | null | undefined
    return {
      id: h.id,
      agency: h.agency,
      badge: h.badge_number,
      officer: h.officer_name,
      caseNumber: h.case_number,
      notes: h.notes,
      itemId: h.collateral_item_id,
      placedAt: h.placed_at,
      releasedAt: h.released_at,
      releaseReason: h.release_reason,
      loanId: h.loan_id,
      ticketNumber: l?.ticket_number ?? '',
      customer: c ? `${c.first_name} ${c.last_name}` : '',
      item: h.collateral_item_id ? itemById.get(h.collateral_item_id) ?? null : null,
    }
  })
}

export async function activePoliceHolds(tenantId: string, loanId: string): Promise<PoliceHold[]> {
  return (await loadPoliceHolds(tenantId, loanId)).filter((h) => !h.releasedAt)
}
