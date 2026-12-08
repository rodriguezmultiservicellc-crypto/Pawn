'use server'

import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'

/**
 * Settings > General: "Voids need a reason" (settings.void_reason_required,
 * patches/0208). Owner / chain_admin — a general setting, not a permission
 * key (rule 56). settings is written with the service role after the check.
 */
export async function setVoidReasonRequiredAction(required: boolean): Promise<{ ok: boolean }> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false }
  const { userId } = await requireRoleInTenant(ctx.tenantId, ['owner', 'chain_admin'])
  const { error } = await createAdminClient()
    .from('settings')
    .update({ void_reason_required: required === true })
    .eq('tenant_id', ctx.tenantId)
  if (error) return { ok: false }
  await logAudit({
    tenantId: ctx.tenantId,
    userId,
    action: 'update',
    tableName: 'settings',
    recordId: ctx.tenantId,
    changes: { void_reason_required: required === true },
  })
  revalidatePath('/', 'layout')
  return { ok: true }
}
