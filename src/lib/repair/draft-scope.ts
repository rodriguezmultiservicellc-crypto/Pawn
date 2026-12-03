import 'server-only'

import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'

/**
 * The guard every repair-draft action starts with: a shop with the repair
 * module and the permission to open a repair ticket ('repair.tickets', same
 * as createRepairTicketAction). Null = not allowed.
 * Guard first; the client it returns is the one to write with.
 */
export async function repairDraftScope() {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return null
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_repair')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant?.has_repair) return null
  const { supabase, userId } = await requirePermission(ctx.tenantId, 'repair.tickets')
  return { supabase, userId, tenantId: ctx.tenantId }
}
