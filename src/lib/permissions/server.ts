import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { resolveTenantAccess } from '@/lib/supabase/tenant-role'
import { cleanHiddenLinks } from '@/lib/nav/menu-links'
import { isBaseRole, QUICK_INTAKE_KEYS, type BaseRole, type PermissionKey } from './catalog'
import { effectivePermissions, type StoredRole } from './effective'

/**
 * The person's OWN role row at a shop: the shop role they are on, else the
 * shop's copy of their standard role (null = the standard defaults).
 * shop_roles has RLS with NO policy, so it is read with the service role —
 * only for the user's own membership, resolved from their session first.
 * `ok: false` = a read failed.
 */
async function ownRole(
  userId: string,
  tenantId: string,
  role: BaseRole,
): Promise<
  | { ok: true; extras: string[]; row: (StoredRole & { menu_hidden_links: string[] }) | null }
  | { ok: false }
> {
  const admin = createAdminClient()
  const { data: membership, error } = await admin
    .from('user_tenants')
    .select('shop_role_id, extra_permissions')
    .eq('user_id', userId)
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
    .maybeSingle()
  if (error) return { ok: false }
  const roleQuery = admin
    .from('shop_roles')
    .select('base_role, permissions, catalog_version, menu_hidden_links')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
  const { data: row, error: rErr } = membership?.shop_role_id
    ? await roleQuery.eq('id', membership.shop_role_id).maybeSingle()
    : await roleQuery.eq('standard_base', role).maybeSingle()
  if (rErr) return { ok: false }
  return { ok: true, extras: membership?.extra_permissions ?? [], row: row ?? null }
}

/** A person's permissions at a shop (patches/0191). */
export async function permissionsFor(userId: string, tenantId: string, role: string | null): Promise<Set<PermissionKey>> {
  if (!isBaseRole(role)) return effectivePermissions({ role, stored: null, extras: [] })
  const own = await ownRole(userId, tenantId, role)
  // A failed read gives NOTHING extra (never more than the person has).
  if (!own.ok) return new Set()
  return effectivePermissions({ role, stored: own.row, extras: own.extras })
}

/**
 * The side-menu links the person's ROLE hides (patches/0203, Settings >
 * Roles). Owner / chain_admin have no shop role: nothing. Display only — a
 * failed read hides nothing (the permissions still gate every page).
 */
export async function roleMenuHidden(userId: string, tenantId: string, role: string | null): Promise<string[]> {
  if (!isBaseRole(role)) return []
  const own = await ownRole(userId, tenantId, role)
  if (!own.ok) {
    console.error('[role-menu] role read failed')
    return []
  }
  return cleanHiddenLinks(own.row?.menu_hidden_links)
}

/** Role + permissions of the signed-in user at a shop. A person locked to
 *  quick intake (patches/0226) keeps only QUICK_INTAKE_KEYS, like getCtx(). */
export async function permissionsAt(
  supabase: SupabaseClient<Database>,
  userId: string,
  tenantId: string,
): Promise<{ role: string | null; permissions: Set<PermissionKey> }> {
  const { role, quickIntakeOnly } = await resolveTenantAccess(supabase, userId, tenantId)
  const held = await permissionsFor(userId, tenantId, role)
  return { role, permissions: quickIntakeOnly ? new Set([...held].filter((k) => QUICK_INTAKE_KEYS.includes(k))) : held }
}

/**
 * Every active member's permissions at a shop (who can be assigned repair
 * work, …). Service role: the caller checked its own permission first.
 * A failed read throws — never guess who may do what.
 */
export async function shopMemberPermissions(tenantId: string): Promise<Map<string, Set<PermissionKey>>> {
  const admin = createAdminClient()
  const [{ data: rows, error }, { data: roles, error: rErr }] = await Promise.all([    admin.from('user_tenants').select('user_id, role, shop_role_id, extra_permissions').eq('tenant_id', tenantId).eq('is_active', true),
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
