'use server'

import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { isStaffOnlyEmail } from '@/lib/auth/username'
import { clearPin, onlyMemberHere, setPin, setUsername } from '@/lib/auth/staff-logins-server'

/**
 * The owner's side of sign-in on Team (patches/0195): the shop's PIN switch,
 * and another member's username, PIN and (username-only accounts) password.
 * Owner / chain_admin — the team is an owner power (rule 56). A username or
 * password only for a person who belongs to no other shop
 * (`onlyMemberHere`); a PIN is this shop's, so for any member.
 */

export type LoginEditResult = { ok: true } | { error: string }

async function ownerCtx() {
  const ctx = await getCtx()
  if (!ctx?.tenantId) throw new Error('no shop')
  const { userId } = await requireOwner(ctx.tenantId)
  return { tenantId: ctx.tenantId, userId }
}

async function isMember(tenantId: string, userId: string): Promise<boolean> {
  const { data } = await createAdminClient()
    .from('user_tenants')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
    .maybeSingle()
  return !!data
}

/** The shop's "Switch clerk with a PIN" switch. */
export async function setCounterPinEnabledAction(enabled: boolean): Promise<LoginEditResult> {
  const { tenantId, userId } = await ownerCtx()
  const { error } = await createAdminClient()
    .from('settings')
    .update({ counter_pin_enabled: enabled === true })
    .eq('tenant_id', tenantId)
  if (error) {
    console.error('[team.pin] switch save failed', error.message)
    return { error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'settings',
    recordId: tenantId,
    changes: { counter_pin_enabled: enabled === true },
  })
  revalidatePath('/team')
  revalidatePath('/', 'layout')
  return { ok: true }
}

export async function setMemberUsernameAction(memberUserId: string, username: string | null): Promise<LoginEditResult> {
  const { tenantId, userId } = await ownerCtx()
  const admin = createAdminClient()
  if (memberUserId !== userId && !(await onlyMemberHere(admin, memberUserId, tenantId))) {
    return { error: 'other_shops' }
  }
  const r = await setUsername(admin, memberUserId, username)
  if ('error' in r) return r
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'profiles',
    recordId: memberUserId,
    changes: { kind: 'username', username: username ? username.trim().toLowerCase() : null },
  })
  revalidatePath('/team')
  return { ok: true }
}

export async function setMemberPinAction(memberUserId: string, pin: string | null): Promise<LoginEditResult> {
  const { tenantId, userId } = await ownerCtx()
  if (!(await isMember(tenantId, memberUserId))) return { error: 'not_member' }
  const r =
    pin == null
      ? (await clearPin(tenantId, memberUserId))
        ? ({ ok: true } as const)
        : ({ error: 'generic' } as const)
      : await setPin({ tenantId, userId: memberUserId, pin, actorId: userId })
  if ('error' in r) return r
  // The PIN itself is never logged.
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'staff_pins',
    recordId: memberUserId,
    changes: { kind: pin == null ? 'pin_removed' : 'pin_set', user_id: memberUserId },
  })
  revalidatePath('/team')
  return { ok: true }
}

/** A new password for a username-only account of this shop alone. */
export async function setMemberPasswordAction(memberUserId: string, password: string): Promise<LoginEditResult> {
  const { tenantId, userId } = await ownerCtx()
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) return { error: 'password_short' }
  const admin = createAdminClient()
  if (!(await onlyMemberHere(admin, memberUserId, tenantId))) return { error: 'other_shops' }
  const { data: u, error: uErr } = await admin.auth.admin.getUserById(memberUserId)
  if (uErr || !u.user) return { error: 'generic' }
  // A real email resets its own password; the owner never sets it.
  if (!isStaffOnlyEmail(u.user.email)) return { error: 'has_email' }
  const { error } = await admin.auth.admin.updateUserById(memberUserId, { password })
  if (error) {
    console.error('[team.password] update failed', error.message)
    return { error: 'generic' }
  }
  // The password itself is never logged.
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'user_tenants',
    recordId: memberUserId,
    changes: { kind: 'password_set_by_owner' },
  })
  return { ok: true }
}
