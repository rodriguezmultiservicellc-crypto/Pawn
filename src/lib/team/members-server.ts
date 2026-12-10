import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import type { TenantRole } from '@/types/database-aliases'
import { isBaseRole, isPermissionKey } from '@/lib/permissions/catalog'
import { loadPinState } from '@/lib/auth/staff-logins-server'
import { isStaffOnlyEmail } from '@/lib/auth/username'
import type { TeamMemberRow } from '@/lib/team/members'

/**
 * A shop's team (active + inactive) with profile, sign-in email and PIN
 * state — the Team list and the employee page (/team/[userId]). Service
 * role: the caller checked 'team.view' first. `onlyUserId` = one person.
 */
export async function loadTeamMembers(
  tenantId: string,
  currentUserId: string,
  onlyUserId?: string,
): Promise<{ members: TeamMemberRow[]; counterPinEnabled: boolean; oneDeviceEnabled: boolean }> {
  const admin = createAdminClient()

  let q = admin
    .from('user_tenants')
    .select('id, user_id, role, is_active, created_at, shop_role_id, extra_permissions, several_devices, quick_intake_only')
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: true })
  if (onlyUserId) q = q.eq('user_id', onlyUserId)
  const { data: members } = await q

  const userIds = Array.from(new Set((members ?? []).map((m) => m.user_id).filter(Boolean) as string[]))

  const profileMap = new Map<string, { full_name: string | null; username: string | null }>()
  // Who belongs to another shop too: the owner never edits their username /
  // password (patches/0195).
  const elsewhere = new Set<string>()
  if (userIds.length > 0) {
    const { data: profiles } = await admin.from('profiles').select('id, full_name, username').in('id', userIds)
    for (const p of profiles ?? []) profileMap.set(p.id, { full_name: p.full_name, username: p.username })
    const { data: memberships, error: mErr } = await admin
      .from('user_tenants')
      .select('user_id, tenant_id')
      .in('user_id', userIds)
    for (const m of memberships ?? []) if (m.tenant_id !== tenantId) elsewhere.add(m.user_id)
    // A failed read: treat everyone as belonging elsewhere (no edits offered).
    if (mErr) for (const id of userIds) elsewhere.add(id)
  }

  // Email + last sign-in live on the auth side (one call per person).
  const authMap = new Map<string, { email: string | null; lastSignInAt: string | null }>()
  await Promise.all(
    userIds.map(async (uid) => {
      const { data } = await admin.auth.admin.getUserById(uid)
      const u = data?.user
      authMap.set(uid, { email: u?.email ?? null, lastSignInAt: u?.last_sign_in_at ?? null })
    }),
  )

  const [pins, devices] = await Promise.all([
    loadPinState(tenantId),
    admin.from('settings').select('one_device_sign_in').eq('tenant_id', tenantId).maybeSingle(),
  ])
  if (devices.error) console.error('[team] device switch read failed', devices.error.message)

  return {
    counterPinEnabled: pins.enabled,
    oneDeviceEnabled: devices.data?.one_device_sign_in === true,
    members: (members ?? []).map((m) => {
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
        isYou: m.user_id === currentUserId,
        username: profile?.username ?? null,
        usernameOnly: isStaffOnlyEmail(auth?.email),
        otherShops: elsewhere.has(m.user_id),
        hasPin: pins.withPin.has(m.user_id),
        severalDevices: m.several_devices === true,
        quickIntakeOnly: m.quick_intake_only === true,
      }
    }),
  }
}
