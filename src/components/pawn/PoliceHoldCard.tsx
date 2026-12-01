/**
 * Police hold panel on the pawn ticket (patches/0157). Server component: the
 * holds table is read with the admin client after the page showed the ticket
 * to staff of this shop.
 */

import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadPoliceHolds, POLICE_HOLD_ROLES, POLICE_RELEASE_ROLES } from '@/lib/pawn/police-hold'
import { PoliceHoldPanel } from './PoliceHoldPanel'

const OPEN = new Set(['active', 'extended', 'partial_paid'])

export async function PoliceHoldCard({
  tenantId,
  loanId,
  loanStatus,
  role,
}: {
  tenantId: string
  loanId: string
  loanStatus: string
  role: string | null
}) {
  const [holds, { data: items }] = await Promise.all([
    loadPoliceHolds(tenantId, loanId),
    createAdminClient()
      .from('loan_collateral_items')
      .select('id, position, description')
      .eq('tenant_id', tenantId)
      .eq('loan_id', loanId)
      .is('deleted_at', null)
      .order('position'),
  ])
  const canPlace = OPEN.has(loanStatus) && (POLICE_HOLD_ROLES as readonly string[]).includes(role ?? '')
  // Nothing to show on a closed ticket that never had a hold.
  if (holds.length === 0 && !canPlace) return null
  return (
    <PoliceHoldPanel
      loanId={loanId}
      holds={holds}
      items={(items ?? []).map((i) => ({ id: i.id, label: `${i.position + 1}. ${i.description}` }))}
      canPlace={canPlace}
      canRelease={(POLICE_RELEASE_ROLES as readonly string[]).includes(role ?? '')}
    />
  )
}
