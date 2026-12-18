'use server'

/**
 * Repair partners (patches/0334, D4): Sol's superadmin connects a store to a
 * workshop store, or ends the connection. Both directions go through the same
 * two functions (repair_partnership_create / _end); ending one never touches
 * jobs already sent. Audited on both stores.
 */

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import { partnerErrorCode, type PartnerError } from '@/lib/repair/partners'

const UUID = z.string().uuid()

export type PartnershipResult = { ok: true } | { ok: false; error: PartnerError }

/** Connect: `storeId` sends its repairs to `workshopId`. */
export async function createRepairPartnershipAction(storeId: string, workshopId: string): Promise<PartnershipResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!UUID.safeParse(storeId).success || !UUID.safeParse(workshopId).success) return { ok: false, error: 'invalid' }
  const { data, error } = await admin.rpc('repair_partnership_create', { p_actor: userId, p_store: storeId, p_workshop: workshopId })
  if (error || !data) return { ok: false, error: partnerErrorCode(error?.message) }
  const r = data as { id: string; vendor_id: string; customer_id: string }
  for (const tenantId of [storeId, workshopId]) {
    await logAudit({
      tenantId,
      userId,
      action: 'repair_partnership_create',
      tableName: 'repair_partnerships',
      recordId: r.id,
      changes: { store: storeId, workshop: workshopId, vendor_id: r.vendor_id, customer_id: r.customer_id },
    })
  }
  revalidatePath(`/admin/tenants/${storeId}`)
  revalidatePath(`/admin/tenants/${workshopId}`)
  return { ok: true }
}

export async function endRepairPartnershipAction(partnershipId: string, reason: string): Promise<PartnershipResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!UUID.safeParse(partnershipId).success) return { ok: false, error: 'invalid' }
  const why = String(reason ?? '').trim()
  if (why.length < 3 || why.length > 500) return { ok: false, error: 'repair_partner_reason_required' }
  const { data, error } = await admin.rpc('repair_partnership_end', { p_actor: userId, p_id: partnershipId, p_reason: why })
  if (error || !data) return { ok: false, error: partnerErrorCode(error?.message) }
  const r = data as { store: string; workshop: string }
  for (const tenantId of [r.store, r.workshop]) {
    await logAudit({ tenantId, userId, action: 'repair_partnership_end', tableName: 'repair_partnerships', recordId: partnershipId, changes: { reason: why } })
  }
  revalidatePath(`/admin/tenants/${r.store}`)
  revalidatePath(`/admin/tenants/${r.workshop}`)
  return { ok: true }
}
