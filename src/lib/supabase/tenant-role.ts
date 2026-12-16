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
 * The shop a request works in: the active-store cookie, else the person's
 * home shop (profiles.tenant_id), else the first shop they belong to — but
 * ONLY a shop that is active and not deleted (patches/0200). Before this a
 * stale cookie or a home shop that was deleted since was used as is: the
 * switcher (which hides deleted shops) showed one store while every page
 * worked in the deleted one (2026-12-16, a Shopify connection landed on the
 * deleted TEST HQ). ONE resolver for getCtx() and the proxy.
 */
export async function resolveActiveTenantId(
  supabase: SupabaseClient<Database>,
  userId: string,
  candidates: Array<string | null | undefined>,
): Promise<string | null> {
  const ids = [...new Set(candidates.filter((c): c is string => !!c))]
  if (ids.length > 0) {
    const { data } = await supabase
      .from('tenants')
      .select('id')
      .in('id', ids)
      .eq('is_active', true)
      .is('deleted_at', null)
    const live = new Set((data ?? []).map((t) => t.id))
    const hit = ids.find((id) => live.has(id))
    if (hit) return hit
  }
  const { data } = await supabase
    .from('user_tenants')
    .select('tenant_id, tenants!inner(id)')
    .eq('user_id', userId)
    .eq('is_active', true)
    .eq('tenants.is_active', true)
    .is('tenants.deleted_at', null)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  return data?.tenant_id ?? null
}
