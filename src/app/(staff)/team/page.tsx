import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import TeamContent from './content'
import type { TenantRole } from '@/types/database-aliases'
import { loadShopRoles } from '@/lib/permissions/roles-server'
import { loadTeamMembers } from '@/lib/team/members-server'
import { loadPlanUsersView, type PlanUsersView } from '@/lib/saas/plan-users-server'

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

  const { members: rows, counterPinEnabled, oneDeviceEnabled } = await loadTeamMembers(ctx.tenantId, ctx.userId)

  // Its roles, for the Role picker and "What they can do" (patches/0191).
  const roles = await loadShopRoles(ctx.tenantId)

  // Users on the plan (rule 76). A failed read shows a line, never a 0.
  let planUsers: PlanUsersView | null = null
  try {
    planUsers = await loadPlanUsersView(ctx.tenantId)
  } catch (e) {
    console.error('[team] plan users', e instanceof Error ? e.message : e)
  }

  return (
    <TeamContent
      roles={roles}
      tenantId={ctx.tenantId}
      members={rows}
      canManage={canManage}
      currentUserId={ctx.userId}
      counterPinEnabled={counterPinEnabled}
      oneDeviceEnabled={oneDeviceEnabled}
      planUsers={planUsers}
    />
  )
}
