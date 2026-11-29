import 'server-only'

/**
 * Receiving (patches/0140): reads for the pages. vendors / inventory_receipts
 * / inventory_receipt_lines have RLS on with NO policy, so they are read with
 * the admin client — ONLY after requireRoleInTenant(RECEIVING_ROLES), and
 * always filtered by tenant_id (rule 8).
 */

import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import type { TenantRole } from '@/types/database-aliases'
import type { Vendor } from './receiving'
import { redirect } from 'next/navigation'

/** Who receives stock and sees what it cost (Eddy, 2026-11-29). */
export const RECEIVING_ROLES: TenantRole[] = ['owner', 'chain_admin', 'manager']


/** The caller's tenant + user + admin client, after the role check. */
export async function receivingContext() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireRoleInTenant(ctx.tenantId, RECEIVING_ROLES)
  return { ctx, tenantId: ctx.tenantId, userId, admin: createAdminClient() }
}

export async function loadVendors(tenantId: string): Promise<Vendor[]> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('vendors')
    .select('id, name, contact_name, phone, email, notes, is_active')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('name')
  return data ?? []
}
