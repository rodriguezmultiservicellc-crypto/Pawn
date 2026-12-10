import { cookies } from 'next/headers'
import { createClient } from './server'
import { firstMembershipTenant, resolveTenantAccess } from './tenant-role'
import { permissionsFor } from '@/lib/permissions/server'
import { QUICK_INTAKE_KEYS, type PermissionKey } from '@/lib/permissions/catalog'
import type { GlobalRole, TenantRole } from '@/types/database-aliases'

export const ACTIVE_TENANT_COOKIE = 'pawn-active-tenant'

export type UserCtx = {
  userId: string
  email: string | null
  globalRole: GlobalRole
  tenantRole: TenantRole | null
  /** Active tenant ID. Null when the user has no membership AND no profile
   *  fallback (fresh signup, or superadmin without an active tenant cookie). */
  tenantId: string | null
  /** The user-scoped Supabase client for direct queries. RLS applies. */
  supabase: Awaited<ReturnType<typeof createClient>>
  /** What they can do at the active shop (patches/0191). Empty without one. */
  permissions: ReadonlySet<PermissionKey>
  /** ctx.can('pos.see_cost') — one permission at the active shop. */
  can: (key: PermissionKey) => boolean
  /** This person opens nothing but /repair/quick at the active shop
   *  (user_tenants.quick_intake_only, patches/0226). Their permissions are
   *  cut to QUICK_INTAKE_KEYS whatever their role or extras say. */
  quickIntakeOnly: boolean
}

/**
 * Resolve the current user + global role + active tenant + tenant role.
 *
 * Resolution rules:
 *   1. Active tenant comes from the `pawn-active-tenant` cookie first.
 *   2. Falls back to profiles.tenant_id (the home tenant set at onboarding).
 *   3. tenantRole queries user_tenants for (user, active tenant). NULL when
 *      the user has no membership at the active tenant.
 *
 * Returns null when the request is unauthenticated. Server components and
 * layouts call this at the top and redirect on null.
 */
export async function getCtx(): Promise<UserCtx | null> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const cookieStore = await cookies()
  const cookieTenantId = cookieStore.get(ACTIVE_TENANT_COOKIE)?.value ?? null

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, tenant_id')
    .eq('id', user.id)
    .maybeSingle()

  const globalRole = (profile?.role as GlobalRole) ?? null
  // Neither: the first shop they belong to (tenant-role.ts).
  const tenantId =
    cookieTenantId ?? (profile?.tenant_id as string | null) ?? (await firstMembershipTenant(supabase, user.id))

  // Own membership, else chain_admin at the shop's HQ (resolveTenantAccess).
  const { role: tenantRole, quickIntakeOnly } = tenantId
    ? await resolveTenantAccess(supabase, user.id, tenantId)
    : { role: null as TenantRole | null, quickIntakeOnly: false }
  const held = tenantId && tenantRole
    ? await permissionsFor(user.id, tenantId, tenantRole)
    : new Set<PermissionKey>()
  const permissions = quickIntakeOnly
    ? new Set([...held].filter((k) => QUICK_INTAKE_KEYS.includes(k)))
    : held

  return {
    userId: user.id,
    email: user.email ?? null,
    globalRole,
    tenantRole,
    tenantId,
    supabase,
    permissions,
    can: (key) => permissions.has(key),
    quickIntakeOnly,
  }
}
