'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant, requireStaff } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import {
  copyCustomerFromSister,
  findSisterMatches,
  type CopyResult,
  type SisterLookup,
  type SisterMatch,
} from '@/lib/customers/sister-store-server'

/**
 * Sister-store customers (rule 51, patches/0174). Finding and bringing over
 * is for any staff at the counter (the clerk scanning the ID); the switch is
 * the owner's. Every action checks the role at the ACTIVE store first; the
 * library then works out the sister stores itself.
 */

const lookupSchema = z.object({
  idNumber: z.string().trim().max(40).nullish(),
  firstName: z.string().trim().max(80).nullish(),
  lastName: z.string().trim().max(80).nullish(),
  dob: z.string().trim().max(10).nullish(),
})

export async function findSisterCustomersAction(q: SisterLookup): Promise<SisterMatch[]> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return []
  await requireStaff(ctx.tenantId)
  const parsed = lookupSchema.safeParse(q)
  if (!parsed.success) return []
  return findSisterMatches(ctx.tenantId, parsed.data)
}

export async function bringCustomerOverAction(input: {
  sourceTenantId: string
  sourceCustomerId: string
  via: 'scan' | 'lookup'
  force?: boolean
}): Promise<CopyResult> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'not_sister' }
  const { userId } = await requireStaff(ctx.tenantId)
  if (!z.uuid().safeParse(input.sourceTenantId).success || !z.uuid().safeParse(input.sourceCustomerId).success) {
    return { ok: false, error: 'not_found' }
  }
  const res = await copyCustomerFromSister({
    tenantId: ctx.tenantId,
    userId,
    sourceTenantId: input.sourceTenantId,
    sourceCustomerId: input.sourceCustomerId,
    via: input.via === 'lookup' ? 'lookup' : 'scan',
    force: input.force === true,
  })
  if (res.ok) revalidatePath('/customers')
  return res
}

/** The store's "share customers with my other stores" switch. Owner / chain_admin. */
export async function setSisterSharingAction(on: boolean): Promise<{ ok: boolean }> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false }
  const { userId } = await requireRoleInTenant(ctx.tenantId, ['owner', 'chain_admin'])
  const { error } = await createAdminClient()
    .from('settings')
    .update({ sister_customer_sharing: on === true })
    .eq('tenant_id', ctx.tenantId)
  if (error) return { ok: false }
  await logAudit({
    tenantId: ctx.tenantId,
    userId,
    action: 'update',
    tableName: 'settings',
    recordId: ctx.tenantId,
    changes: { sister_customer_sharing: on === true },
  })
  revalidatePath('/settings/general')
  return { ok: true }
}
