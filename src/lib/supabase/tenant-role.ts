import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import type { TenantRole } from '@/types/database-aliases'

/**
 * The user's role at a shop: their own membership there, else
 * 'chain_admin' when they are chain_admin at the shop's HQ (the multi-store
 * model: a chain owner works in every branch without a row per branch).
 *
 * ONE resolver for getCtx() (pages, layouts) and the proxy, so a chain
 * admin who switches into a branch is staff there in both — before this the
 * proxy and the staff layout only read direct membership and sent them to
 * /no-tenant. requireRoleInTenant() / switchTenantAction() apply the same
 * rule.
 */
export async function resolveTenantRole(
  supabase: SupabaseClient<Database>,
  userId: string,
  tenantId: string,
): Promise<TenantRole | null> {
  return (await resolveTenantAccess(supabase, userId, tenantId)).role
}

/**
 * resolveTenantRole + whether the person may open nothing but Repair quick
 * intake at the shop (`user_tenants.quick_intake_only`, patches/0226). The
 * proxy and getCtx() read both in one query. A chain admin (no row of their
 * own at the shop) is never locked.
 */
export async function resolveTenantAccess(
  supabase: SupabaseClient<Database>,
  userId: string,
  tenantId: string,
): Promise<{ role: TenantRole | null; quickIntakeOnly: boolean }> {
  const { data: direct } = await supabase
    .from('user_tenants')
    .select('role, quick_intake_only')
    .eq('user_id', userId)
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
    .maybeSingle()
  if (direct?.role) return { role: direct.role as TenantRole, quickIntakeOnly: direct.quick_intake_only === true }
  return { role: await chainAdminRole(supabase, userId, tenantId), quickIntakeOnly: false }
}

/** 'chain_admin' when the person is chain_admin at the shop's HQ. */
async function chainAdminRole(
  supabase: SupabaseClient<Database>,
  userId: string,
  tenantId: string,
): Promise<TenantRole | null> {

  const { data: tenant } = await supabase
    .from('tenants')
    .select('parent_tenant_id')
    .eq('id', tenantId)
    .maybeSingle()
  if (!tenant?.parent_tenant_id) return null

  const { data: chain } = await supabase
    .from('user_tenants')
    .select('role')
    .eq('user_id', userId)
    .eq('tenant_id', tenant.parent_tenant_id)
    .eq('role', 'chain_admin')
    .eq('is_active', true)
    .maybeSingle()
  return chain ? 'chain_admin' : null
}

/**
 * The shop to open when the browser has no active-shop cookie and the
 * profile no home shop: the person's first active membership (Eddy,
 * 2026-12-04 — a clerk added on Team, username-only or not, landed on
 * /no-tenant on their first sign-in). getCtx() and the proxy both use it.
 */
export async function firstMembershipTenant(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from('user_tenants')
    .select('tenant_id')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  return data?.tenant_id ?? null
}
