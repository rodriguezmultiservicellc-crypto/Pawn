'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { findAccountIdByEmail } from '@/lib/auth/account-access'
import { logAudit } from '@/lib/audit'
import { resolveRoleChoice } from '@/lib/permissions/roles-server'
import { cleanPermissionList } from '@/lib/permissions/effective'
import { isBaseRole } from '@/lib/permissions/catalog'
import type { TenantRole } from '@/types/database-aliases'
import { isValidUsername, newStaffOnlyEmail, normalizeUsername } from '@/lib/auth/username'
import { setUsername } from '@/lib/auth/staff-logins-server'
import { endSignIns } from '@/lib/auth/sign-in-devices-server'
import { changeUsersWithBilling, checkUserChange } from '@/lib/saas/plan-users-server'
import { planUserErrorCode } from '@/lib/saas/plan-users'

/**
 * Team-management server actions: invite a new staff member, change
 * an existing member's role, deactivate / reactivate a member.
 *
 * All gated to owner / chain_admin (managers can VIEW the team but
 * not modify). The 'client' role is intentionally excluded from the
 * staff-side enum below — clients are onboarded through the customer-
 * portal invite flow at /customers/[id], not here.
 */

export type StaffRole = Exclude<TenantRole, 'client'>

const inviteSchema = z.object({
  // Not asked for a username-only account (how = 'username', patches/0195).
  email: z.string().trim().email().max(254).optional(),
  // A role choice: owner / chain_admin, base:<role> or shop:<uuid> (patches/0191).
  role: z.string().min(1).max(80),
  full_name: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z.string().min(1).max(120).nullable().optional(),
    )
    .transform((v) => v ?? null),
})

export type InviteState = {
  ok?: boolean
  error?: string
  fieldErrors?: Record<string, string>
  /** Invite link for a BRAND-NEW account, to hand to the invitee. Never set
   *  when the email already had an account. */
  manualLink?: string | null
  /** 'existing' = the email already had an account: it was added to this
   *  shop and no link exists. */
  delivered?: 'email' | 'manual' | 'existing' | 'password' | 'username'
}

export async function inviteTeamMemberAction(
  _prev: InviteState,
  formData: FormData,
): Promise<InviteState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { userId } = await requireRoleInTenant(ctx.tenantId, [
    'owner',
    'chain_admin',
  ])

  const howRaw = formData.get('how')
  const how: 'link' | 'password' | 'username' =
    howRaw === 'password' ? 'password' : howRaw === 'username' ? 'username' : 'link'
  const emailRaw = formData.get('email')
  const parsed = inviteSchema.safeParse({
    email: how === 'username' || typeof emailRaw !== 'string' || emailRaw.trim() === '' ? undefined : emailRaw,
    role: formData.get('role'),
    full_name: formData.get('full_name'),
  })
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.')
      if (path) fieldErrors[path] = issue.message
    }
    return { fieldErrors }
  }
  const v = parsed.data
  if (how !== 'username' && !v.email) return { fieldErrors: { email: 'email_required' } }
  // Username-only (patches/0195): the account's email is never mailed.
  const email = how === 'username' ? newStaffOnlyEmail() : v.email!.toLowerCase()
  // "Set a password now" (2026-12-03): the owner types the first password and
  // the account is ready at once — no link. Only for a NEW account: an email
  // that already has one is added to the shop and its password is never
  // touched (setting it would be taking over someone else's login).
  const password = String(formData.get('password') ?? '')
  if (how !== 'link' && (password.length < 8 || password.length > 72)) {
    return { fieldErrors: { password: 'password_short' } }
  }
  // A username: required without an email, optional with a password.
  const usernameRaw = String(formData.get('username') ?? '').trim()
  const username = how === 'link' || usernameRaw === '' ? null : normalizeUsername(usernameRaw)
  if (how === 'username' && !username) return { fieldErrors: { username: 'username_required' } }
  if (username != null) {
    if (!isValidUsername(username)) return { fieldErrors: { username: 'bad_username' } }
    const { data: taken, error: takenErr } = await createAdminClient()
      .from('profiles')
      .select('id')
      .eq('username', username)
      .maybeSingle()
    if (takenErr) return { error: 'auth_lookup_failed' }
    if (taken) return { fieldErrors: { username: 'username_taken' } }
  }
  const choice = await resolveRoleChoice(ctx.tenantId, v.role)
  if (!choice.ok) return { fieldErrors: { role: choice.error } }

  const admin = createAdminClient()

  // Does this email already have an account?
  //
  // If it does, we add the membership and STOP — no link is minted. A magic
  // link is a login: returning one here let the inviter sign in as whoever
  // owns that email (another shop's owner, the platform operator). The
  // person already has their own way in; they just gain this shop.
  //
  // Only a brand-new account gets an invite link handed to the inviter.
  const existing = await findAccountIdByEmail(admin, email)
  if (!existing.ok) {
    console.error('[team.invite] account lookup failed', existing.error)
    return { error: 'auth_lookup_failed' }
  }

  // The plan's users (rule 76): refused BEFORE an account is made when one
  // more would be above the plan and extra users are not sold (or billing
  // cannot add it). Decided again at the write below.
  const room = await checkUserChange({
    tenantId: ctx.tenantId,
    userId: existing.userId,
    after: { role: choice.role, is_active: true },
  })
  if (!room.ok) return { error: planUserErrorCode(room) }

  let userIdNew: string | null = existing.userId
  let actionLink: string | null = null
  const isExistingAccount = existing.userId !== null

  if (!isExistingAccount && how !== 'link') {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: v.full_name ? { full_name: v.full_name } : undefined,
    })
    if (error || !data.user) {
      console.error('[team.invite] createUser error', error?.message)
      return { error: 'auth_create_failed' }
    }
    userIdNew = data.user.id
  } else if (!isExistingAccount) {
    type GenLinkResp = {
      data?: { properties?: { action_link?: string }; user?: { id?: string } }
      error?: { message?: string } | null
    }
    const appUrl = await resolveAppUrl()
    if (!appUrl) return { error: 'app_url_not_configured' }
    const redirectTo = `${appUrl}/login?next=/dashboard`

    try {
      // 'invite' only. It creates the account; if Supabase says the email is
      // already registered (a race with another invite), we fail rather than
      // fall back to a magic link for an account we did not just create.
      const resp = (await admin.auth.admin.generateLink({
        type: 'invite',
        email,
        options: { redirectTo },
      })) as unknown as GenLinkResp
      if (resp.error) {
        console.error('[team.invite] generateLink error', resp.error.message)
        return { error: 'auth_invite_failed' }
      }
      actionLink = resp.data?.properties?.action_link ?? null
      userIdNew = resp.data?.user?.id ?? null
    } catch (err) {
      console.error('[team.invite] generateLink threw', err)
      return { error: 'auth_invite_failed' }
    }

    // Some Supabase versions do not echo user.id — look the new account up.
    if (!userIdNew) {
      const created = await findAccountIdByEmail(admin, email)
      userIdNew = created.ok ? created.userId : null
    }
  }
  if (!userIdNew) return { error: 'auth_lookup_failed' }

  // Upsert the membership row. UNIQUE(user_id, tenant_id) means re-
  // inviting an existing member just rebumps role + reactivates. Through the
  // plan's users (rule 76): an extra user goes on the bill first.
  const newUserId = userIdNew
  const member = await changeUsersWithBilling({
    change: { tenantId: ctx.tenantId, userId: newUserId, after: { role: choice.role, is_active: true } },
    actorId: userId,
    reason: 'team_invite',
    write: async () => {
      const { error: utErr } = await admin.from('user_tenants').upsert(
        {
          user_id: newUserId,
          tenant_id: ctx.tenantId!,
          role: choice.role,
          shop_role_id: choice.shopRoleId,
          is_active: true,
        },
        { onConflict: 'user_id,tenant_id' },
      )
      return utErr ? { ok: false as const, error: 'membership_failed' } : { ok: true as const }
    },
  })
  if (!member.ok) return { error: planUserErrorCode(member) }

  // The username goes on a NEW account only — an existing account's
  // sign-in is its owner's (patches/0195).
  let usernameSaved = false
  if (username != null && !isExistingAccount) {
    const r = await setUsername(admin, userIdNew, username)
    if ('error' in r) return { error: r.error }
    usernameSaved = true
  }

  // A person with no home shop gets this one, so their first sign-in opens
  // it (getCtx falls back to the first membership anyway).
  {
    const { data: home } = await admin.from('profiles').select('tenant_id').eq('id', userIdNew).maybeSingle()
    if (!home?.tenant_id) {
      await admin.from('profiles').upsert({ id: userIdNew, tenant_id: ctx.tenantId }, { onConflict: 'id' })
    }
  }

  // Seed profile.full_name if provided + missing.
  if (v.full_name) {
    const { data: existingProfile } = await admin
      .from('profiles')
      .select('full_name')
      .eq('id', userIdNew)
      .maybeSingle()
    if (!existingProfile?.full_name) {
      await admin
        .from('profiles')
        .upsert({ id: userIdNew, full_name: v.full_name })
    }
  }

  await logAudit({
    tenantId: ctx.tenantId,
    userId,
    action: 'create',
    tableName: 'user_tenants',
    recordId: userIdNew,
    changes: {
      invited_email: how === 'username' ? null : email,
      username: usernameSaved ? username : null,
      role: choice.role,
      shop_role_id: choice.shopRoleId,
      existing_account: isExistingAccount,
      // How a NEW account got in; the password itself is never logged.
      method: isExistingAccount ? 'existing' : how,
    },
  })

  revalidatePath('/team')
  if (isExistingAccount) {
    // Added to the shop; they sign in the way they already do. No link.
    return { ok: true, delivered: 'existing', manualLink: null }
  }
  if (how === 'password') return { ok: true, delivered: 'password', manualLink: null }
  if (how === 'username') return { ok: true, delivered: 'username', manualLink: null }
  return {
    ok: true,
    delivered: 'manual', // platform-side staff invites email is out of scope for v1
    manualLink: actionLink,
  }
}

export type ChangeRoleState = { ok?: boolean; error?: string }

export async function changeMemberRoleAction(
  _prev: ChangeRoleState,
  formData: FormData,
): Promise<ChangeRoleState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { userId: actorId } = await requireRoleInTenant(ctx.tenantId, [
    'owner',
    'chain_admin',
  ])

  const userIdTarget = String(formData.get('user_id') ?? '')
  // owner / chain_admin, base:<role> (standard) or shop:<uuid> (patches/0191).
  const choice = await resolveRoleChoice(ctx.tenantId, String(formData.get('role') ?? ''))
  if (!userIdTarget || !choice.ok) return { error: 'invalid' }
  const newRole = { data: choice.role }

  // Prevent self-demotion from owner — there has to be at least one
  // owner left. Refuse if the actor is the only owner trying to step
  // themselves down.
  if (userIdTarget === actorId && newRole.data !== 'owner') {
    const admin = createAdminClient()
    const { count } = await admin
      .from('user_tenants')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', ctx.tenantId)
      .eq('role', 'owner')
      .eq('is_active', true)
    if ((count ?? 0) <= 1) return { error: 'last_owner' }
  }

  const admin = createAdminClient()
  const { error } = await admin
    .from('user_tenants')
    .update({ role: newRole.data, shop_role_id: choice.shopRoleId })
    .eq('user_id', userIdTarget)
    .eq('tenant_id', ctx.tenantId)
  if (error) return { error: error.message }

  await logAudit({
    tenantId: ctx.tenantId,
    userId: actorId,
    action: 'update',
    tableName: 'user_tenants',
    recordId: userIdTarget,
    changes: { new_role: newRole.data, shop_role_id: choice.shopRoleId },
  })

  revalidatePath('/team')
  return { ok: true }
}

export async function setMemberActiveAction(
  _prev: { ok?: boolean; error?: string },
  formData: FormData,
): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { userId: actorId } = await requireRoleInTenant(ctx.tenantId, [
    'owner',
    'chain_admin',
  ])

  const userIdTarget = String(formData.get('user_id') ?? '')
  const targetActive = String(formData.get('is_active') ?? '') === 'on'
  if (!userIdTarget) return { error: 'invalid' }

  const admin = createAdminClient()

  // Last-owner guard on deactivation.
  if (!targetActive) {
    const { data: target } = await admin
      .from('user_tenants')
      .select('role')
      .eq('user_id', userIdTarget)
      .eq('tenant_id', ctx.tenantId)
      .maybeSingle()
    if (target?.role === 'owner') {
      const { count } = await admin
        .from('user_tenants')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', ctx.tenantId)
        .eq('role', 'owner')
        .eq('is_active', true)
      if ((count ?? 0) <= 1) return { error: 'last_owner' }
    }
  }

  // The plan's users (rule 76): reactivating one above the plan bills an
  // extra user first (or is refused); deactivating lowers the bill after.
  const { data: member, error: mErr } = await admin
    .from('user_tenants')
    .select('role')
    .eq('user_id', userIdTarget)
    .eq('tenant_id', ctx.tenantId)
    .maybeSingle()
  if (mErr) return { error: 'generic' }
  if (!member) return { error: 'invalid' }
  const tenantId = ctx.tenantId
  const written = await changeUsersWithBilling({
    change: { tenantId, userId: userIdTarget, after: { role: member.role, is_active: targetActive } },
    actorId,
    reason: targetActive ? 'team_reactivate' : 'team_deactivate',
    write: async () => {
      const { error } = await admin
        .from('user_tenants')
        .update({ is_active: targetActive })
        .eq('user_id', userIdTarget)
        .eq('tenant_id', tenantId)
      return error ? { ok: false as const, error: error.message } : { ok: true as const }
    },
  })
  if (!written.ok) return { error: planUserErrorCode(written) }

  // Deactivated and staff nowhere else: their open sign-ins end now
  // (patches/0225), so a screen left open does not stay up until a click.
  let signInsEnded: number | null = null
  if (!targetActive && userIdTarget !== actorId) {
    const { count, error: oErr } = await admin
      .from('user_tenants')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userIdTarget)
      .eq('is_active', true)
      .neq('role', 'client')
    if (!oErr && (count ?? 0) === 0) {
      signInsEnded = await endSignIns({
        userId: userIdTarget,
        reason: 'deactivated',
        byUserId: actorId,
        tenantId: ctx.tenantId,
      })
    }
  }

  await logAudit({
    tenantId: ctx.tenantId,
    userId: actorId,
    action: 'update',
    tableName: 'user_tenants',
    recordId: userIdTarget,
    changes: { is_active: targetActive, ...(signInsEnded != null ? { sign_ins_ended: signInsEnded } : {}) },
  })

  revalidatePath('/team')
  return { ok: true }
}

async function resolveAppUrl(): Promise<string> {
  const fromEnv = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '')
  if (fromEnv && !fromEnv.includes('localhost')) return fromEnv
  try {
    const h = await headers()
    const host = h.get('x-forwarded-host') ?? h.get('host') ?? ''
    const proto =
      h.get('x-forwarded-proto') ??
      (host.includes('localhost') ? 'http' : 'https')
    if (host) return `${proto}://${host}`.replace(/\/$/, '')
  } catch {}
  const vercelUrl = process.env.VERCEL_URL
  if (vercelUrl) return `https://${vercelUrl}`.replace(/\/$/, '')
  return fromEnv
}

export type ExtrasState = { ok?: boolean; error?: string }

/**
 * Per-person extras (patches/0191): powers given to ONE person on top of
 * their role. Only keys their base role may hold are kept (cleanPermissionList);
 * an owner / chain admin has everything and takes none.
 */
export async function setMemberExtrasAction(userIdTarget: string, keys: string[]): Promise<ExtrasState> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId: actorId } = await requireRoleInTenant(ctx.tenantId, ['owner', 'chain_admin'])

  const admin = createAdminClient()
  const { data: target, error: tErr } = await admin
    .from('user_tenants')
    .select('id, role, extra_permissions')
    .eq('user_id', String(userIdTarget))
    .eq('tenant_id', ctx.tenantId)
    .maybeSingle()
  if (tErr) return { error: 'generic' }
  if (!target || !isBaseRole(target.role)) return { error: 'invalid' }

  const extras = cleanPermissionList(Array.isArray(keys) ? keys.map(String) : [], target.role)
  const { error } = await admin.from('user_tenants').update({ extra_permissions: extras }).eq('id', target.id)
  if (error) return { error: 'generic' }

  await logAudit({
    tenantId: ctx.tenantId,
    userId: actorId,
    action: 'member_extras',
    tableName: 'user_tenants',
    recordId: String(userIdTarget),
    changes: { before: target.extra_permissions, after: extras },
  })
  revalidatePath('/team')
  return { ok: true }
}
