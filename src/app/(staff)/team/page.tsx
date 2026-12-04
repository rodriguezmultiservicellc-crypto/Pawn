import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import TeamContent, { type TeamMemberRow } from './content'
import type { TenantRole } from '@/types/database-aliases'
import { loadShopRoles } from '@/lib/permissions/roles-server'
import { isBaseRole, isPermissionKey } from '@/lib/permissions/catalog'
import { loadPinState } from '@/lib/auth/staff-logins-server'
import { isStaffOnlyEmail } from '@/lib/auth/username'

const TEAM_MANAGE_ROLES = new Set<TenantRole>(['owner', 'chain_admin'])

/**
 * /team — list staff at the active tenant + invite/remove flow.
 *
 * Read access: the 'team.view' permission (manager by default; patches/0191).
 * Write access (invite, role change, deactivate): owner / chain_admin
 * only — managers can SEE who's on the team but can't change roles
 * or revoke. The page passes a `canManage` prop so the UI hides the
 * action affordances for managers.
 */
export default async function TeamPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.tenantRole || !ctx.can('team.view')) {
    redirect('/dashboard')
  }
  const canManage = TEAM_MANAGE_ROLES.has(ctx.tenantRole)

  const admin = createAdminClient()

  // Pull all user_tenants rows (active + inactive) with the joined
  // profile + auth.users email. Auth-side data needs admin client.
  const { data: members } = await admin
    .from('user_tenants')
    .select(
      'id, user_id, role, is_active, created_at, shop_role_id, extra_permissions',
    )
    .eq('tenant_id', ctx.tenantId)
    .order('created_at', { ascending: true })

  const userIds = Array.from(
    new Set((members ?? []).map((m) => m.user_id).filter(Boolean) as string[]),
  )

  // Profile lookup (full_name, language).
  const profileMap = new Map<
    string,
    { full_name: string | null; language: string | null; username: string | null }
  >()
  // Who belongs to another shop too: the owner never edits their username /
  // password (patches/0195).
  const elsewhere = new Set<string>()
  if (userIds.length > 0) {
    const { data: profiles } = await admin
      .from('profiles')
      .select('id, full_name, language, username')
      .in('id', userIds)
    for (const p of profiles ?? []) {
      profileMap.set(p.id, {
        full_name: p.full_name,
        language: p.language,
        username: p.username,
      })
    }
    const { data: memberships, error: mErr } = await admin
      .from('user_tenants')
      .select('user_id, tenant_id')
      .in('user_id', userIds)
    for (const m of memberships ?? []) if (m.tenant_id !== ctx.tenantId) elsewhere.add(m.user_id)
    // A failed read: treat everyone as belonging elsewhere (no edits offered).
    if (mErr) for (const id of userIds) elsewhere.add(id)
  }

  // Auth-side lookup for email + last_sign_in_at. We loop because
  // admin.auth.admin.getUserById is single-call. Cap the page size in
  // the UI to avoid a big fan-out — for v1 we accept the latency on
  // small teams.
  const authMap = new Map<
    string,
    { email: string | null; lastSignInAt: string | null }
  >()
  await Promise.all(
    userIds.map(async (uid) => {
      const { data } = await admin.auth.admin.getUserById(uid)
      const u = data?.user
      authMap.set(uid, {
        email: u?.email ?? null,
        lastSignInAt: u?.last_sign_in_at ?? null,
      })
    }),
  )

  const pins = await loadPinState(ctx.tenantId)

  const rows: TeamMemberRow[] = (members ?? []).map((m) => {
    const profile = profileMap.get(m.user_id) ?? null
    const auth = authMap.get(m.user_id) ?? null
    return {
      id: m.id,
      userId: m.user_id,
      email: auth?.email ?? null,
      fullName: profile?.full_name ?? null,
      role: m.role as TenantRole,
      roleChoice: m.shop_role_id ? `shop:${m.shop_role_id}` : isBaseRole(m.role) ? `base:${m.role}` : m.role,
      extras: (m.extra_permissions ?? []).filter(isPermissionKey),
      isActive: m.is_active,
      lastSignInAt: auth?.lastSignInAt ?? null,
      memberSince: m.created_at,
      isYou: m.user_id === ctx.userId,
      username: profile?.username ?? null,
      usernameOnly: isStaffOnlyEmail(auth?.email),
      otherShops: elsewhere.has(m.user_id),
      hasPin: pins.withPin.has(m.user_id),
    }
  })

  // Its roles, for the Role picker and "What they can do" (patches/0191).
  const roles = await loadShopRoles(ctx.tenantId)

  return (
    <TeamContent
      roles={roles}
      tenantId={ctx.tenantId}
      members={rows}
      canManage={canManage}
      currentUserId={ctx.userId}
      counterPinEnabled={pins.enabled}
    />
  )
}
