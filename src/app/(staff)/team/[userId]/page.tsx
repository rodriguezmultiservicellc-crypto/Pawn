import { notFound, redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import type { TenantRole } from '@/types/database-aliases'
import { loadShopRoles } from '@/lib/permissions/roles-server'
import { loadTeamMembers } from '@/lib/team/members-server'
import { currentSessionId, listSignIns } from '@/lib/auth/sign-in-devices-server'
import EmployeeContent from './content'

const TEAM_MANAGE_ROLES = new Set<TenantRole>(['owner', 'chain_admin'])

/**
 * One person on the team (Eddy, 2026-12-10: "I need to be able to adjust
 * those myself … I want a user / employee page"): sign-in (username, PIN,
 * password), role, what they can do, active. Same rules as /team: anyone
 * with 'team.view' sees it; only owner / chain_admin change anything — the
 * server actions check that again.
 */
export default async function EmployeePage(props: { params: Promise<{ userId: string }> }) {
  const { userId } = await props.params
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.tenantRole || !ctx.can('team.view')) redirect('/dashboard')
  if (!/^[0-9a-f-]{36}$/i.test(userId)) notFound()

  const [{ members, counterPinEnabled, oneDeviceEnabled }, roles] = await Promise.all([
    loadTeamMembers(ctx.tenantId, ctx.userId, userId),
    loadShopRoles(ctx.tenantId),
  ])
  const member = members[0]
  if (!member) notFound()

  // Where they are signed in (patches/0225): the owner, or the person themselves.
  const canManage = TEAM_MANAGE_ROLES.has(ctx.tenantRole)
  const devices =
    canManage || member.isYou ? await listSignIns(member.userId, await currentSessionId(ctx.supabase)) : null

  return (
    <EmployeeContent
      member={member}
      roles={roles}
      canManage={canManage}
      counterPinEnabled={counterPinEnabled}
      oneDeviceEnabled={oneDeviceEnabled}
      devices={devices}
    />
  )
}
