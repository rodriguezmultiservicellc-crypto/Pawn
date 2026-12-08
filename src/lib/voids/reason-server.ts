import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { getCtx } from '@/lib/supabase/ctx'
import { hasPermission } from '@/lib/supabase/guards'
import { voidReasonOptional, voidReasonOrDefault } from './reason'

/**
 * Does this shop ask a reason on voids (settings.void_reason_required,
 * patches/0208)? Read with the service role: settings is owner-only through
 * RLS (rule 53) and a clerk voids too. A failed read throws — never treat it
 * as "no reason needed".
 */
export async function shopRequiresVoidReason(tenantId: string): Promise<boolean> {
  const { data, error } = await createAdminClient()
    .from('settings')
    .select('void_reason_required')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`void reason setting: ${error.message}`)
  return data?.void_reason_required ?? true
}

/** May the signed-in person void without typing a reason at this shop? */
export async function voidReasonOptionalAt(tenantId: string): Promise<boolean> {
  return voidReasonOptional(
    await shopRequiresVoidReason(tenantId),
    await hasPermission(tenantId, 'settings.void_without_reason'),
  )
}

/** The same at the active shop. */
export async function voidReasonOptionalNow(): Promise<boolean> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return false
  return voidReasonOptional(await shopRequiresVoidReason(ctx.tenantId), ctx.can('settings.void_without_reason'))
}

/**
 * Call FIRST in a void / cancel action, before its schema reads the form:
 * an empty reason becomes "No reason given" when this person may skip it,
 * so the schema (and the database's own reason checks) see a reason. A
 * reason that was typed is left as is — the schema still checks it.
 */
export async function fillVoidReason(formData: FormData, field = 'reason'): Promise<void> {
  const raw = formData.get(field)
  if (typeof raw === 'string' && raw.trim()) return
  if (!(await voidReasonOptionalNow())) return
  const filled = voidReasonOrDefault(raw, true)
  if (filled) formData.set(field, filled)
}
