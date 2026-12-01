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

export async function activePoliceHolds(tenantId: string, loanId: string): Promise<PoliceHold[]> {
  return (await loadPoliceHolds(tenantId, loanId)).filter((h) => !h.releasedAt)
}
