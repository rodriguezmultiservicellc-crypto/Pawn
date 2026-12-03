import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveTenantRole } from '@/lib/supabase/tenant-role'
import { isBaseRole, type PermissionKey } from './catalog'
import { effectivePermissions, type StoredRole } from './effective'

/**
 * A person's permissions at a shop (patches/0191). shop_roles has RLS with
 * NO policy, so the role row is read with the service role — only for the
 * user's OWN membership, resolved from their session first.
 */
export async function permissionsFor(userId: string, tenantId: string, role: string | null): Promise<Set<PermissionKey>> {
  if (!isBaseRole(role)) return effectivePermissions({ role, stored: null, extras: [] })
  const admin = createAdminClient()
  const { data: membership, error } = await admin
    .from('user_tenants')
    .select('shop_role_id, extra_permissions')
    .eq('user_id', userId)
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
    .maybeSingle()
  // A failed read gives NOTHING extra (never more than the person has).
  if (error) return new Set()

  let stored: StoredRole | null = null
  const roleQuery = admin
    .from('shop_roles')
    .select('base_role, permissions, catalog_version')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
  const { data: roleRow, error: rErr } = membership?.shop_role_id
    ? await roleQuery.eq('id', membership.shop_role_id).maybeSingle()
    : await roleQuery.eq('standard_base', role).maybeSingle()
  if (rErr) return new Set()
  if (roleRow) stored = roleRow
  return effectivePermissions({ role, stored, extras: membership?.extra_permissions ?? [] })
}

/** Role + permissions of the signed-in user at a shop. */
export async function permissionsAt(
  supabase: SupabaseClient<Database>,
  userId: string,
  tenantId: string,
): Promise<{ role: string | null; permissions: Set<PermissionKey> }> {
  const role = await resolveTenantRole(supabase, userId, tenantId)
  return { role, permissions: await permissionsFor(userId, tenantId, role) }
}

/**
 * Every active member's permissions at a shop (who can be assigned repair
 * work, …). Service role: the caller checked its own permission first.
 * A failed read throws — never guess who may do what.
 */
export async function shopMemberPermissions(tenantId: string): Promise<Map<string, Set<PermissionKey>>> {
  const admin = createAdminClient()
  const [{ data: rows, error }, { data: roles, error: rErr }] = await Promise.all([
    admin.from('user_tenants').select('user_id, role, shop_role_id, extra_permissions').eq('tenant_id', tenantId).eq('is_active', true),
    admin
      .from('shop_roles')
      .select('id, standard_base, base_role, permissions, catalog_version')
      .eq('tenant_id', tenantId)
      .is('deleted_at', null),
  ])
  if (error || rErr) throw new Error(`member_permissions_read: ${(error ?? rErr)!.message}`)
  const byId = new Map((roles ?? []).map((r) => [r.id, r]))
  const byStandard = new Map((roles ?? []).filter((r) => r.standard_base).map((r) => [r.standard_base as string, r]))
  const out = new Map<string, Set<PermissionKey>>()
  for (const u of rows ?? []) {
    const stored: StoredRole | null = (u.shop_role_id ? byId.get(u.shop_role_id) : byStandard.get(u.role)) ?? null
    out.set(u.user_id, effectivePermissions({ role: u.role, stored, extras: u.extra_permissions ?? [] }))
  }
  return out
}
