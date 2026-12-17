'use server'

import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { isStaffOnlyEmail } from '@/lib/auth/username'
import { clearPin, onlyMemberHere, setPin, setUsername } from '@/lib/auth/staff-logins-server'
import { endSignIns } from '@/lib/auth/sign-in-devices-server'
import { changeUsersWithBilling } from '@/lib/saas/plan-users-server'
import { planUserErrorCode } from '@/lib/saas/plan-users'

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

// ── Devices (patches/0225) ──────────────────────────────────────────────────

/** The shop's "one device per person" switch. From each person's next sign-in. */
export async function setOneDeviceAction(enabled: boolean): Promise<LoginEditResult> {
  const { tenantId, userId } = await ownerCtx()
  const { error } = await createAdminClient()
    .from('settings')
    .update({ one_device_sign_in: enabled === true })
    .eq('tenant_id', tenantId)
  if (error) {
    console.error('[team.devices] switch save failed', error.message)
    return { error: 'generic' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'settings',
    recordId: tenantId,
    changes: { one_device_sign_in: enabled === true },
  })
  revalidatePath('/team')
  return { ok: true }
}

/** This person may stay signed in on several devices here (the exception). */
export async function setMemberSeveralDevicesAction(memberUserId: string, allowed: boolean): Promise<LoginEditResult> {
  const { tenantId, userId } = await ownerCtx()
  const { data, error } = await createAdminClient()
    .from('user_tenants')
    .update({ several_devices: allowed === true })
    .eq('tenant_id', tenantId)
    .eq('user_id', memberUserId)
    .select('id')
  if (error) {
    console.error('[team.devices] exception save failed', error.message)
    return { error: 'generic' }
  }
  if (!data?.length) return { error: 'not_member' }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'user_tenants',
    recordId: memberUserId,
    changes: { kind: 'several_devices', user_id: memberUserId, several_devices: allowed === true },
  })
  revalidatePath(`/team/${memberUserId}`)
  return { ok: true }
}

/**
 * Lock a member to Repair quick intake at this shop (patches/0226): a phone
 * kept signed in for it opens nothing else. Never yourself, never an owner /
 * chain admin (they would lock the shop out of its own setup).
 */
export async function setMemberQuickIntakeOnlyAction(memberUserId: string, on: boolean): Promise<LoginEditResult> {
  const { tenantId, userId } = await ownerCtx()
  if (memberUserId === userId) return { error: 'not_lockable' }
  const admin = createAdminClient()
  const { data: row, error: readErr } = await admin
    .from('user_tenants')
    .select('role, is_active')
    .eq('tenant_id', tenantId)
    .eq('user_id', memberUserId)
    .maybeSingle()
  if (readErr) return { error: 'generic' }
  if (!row) return { error: 'not_member' }
  if (on && (row.role === 'owner' || row.role === 'chain_admin' || row.role === 'client')) return { error: 'not_lockable' }
  // The phone is not a plan user (rule 76): locking frees a user, unlocking
  // takes one — above the plan it is billed first, or refused.
  const written = await changeUsersWithBilling({
    change: { tenantId, userId: memberUserId, after: { role: row.role, is_active: row.is_active, quick_intake_only: on === true } },
    actorId: userId,
    reason: on ? 'quick_intake_lock' : 'quick_intake_unlock',
    write: async () => {
      const { error } = await admin
        .from('user_tenants')
        .update({ quick_intake_only: on === true })
        .eq('tenant_id', tenantId)
        .eq('user_id', memberUserId)
      if (error) console.error('[team.quick-intake-only] save failed', error.message)
      return error ? { ok: false as const, error: 'generic' } : { ok: true as const }
    },
  })
  if (!written.ok) return { error: planUserErrorCode(written) }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'user_tenants',
    recordId: memberUserId,
    changes: { kind: 'quick_intake_only', user_id: memberUserId, quick_intake_only: on === true },
  })
  revalidatePath(`/team/${memberUserId}`)
  return { ok: true }
}

/**
 * Sign a member out on every device (a lost phone, someone leaving). Not a
 * person who also works at another shop — that would sign them out there
 * too (`onlyMemberHere`, as for their username).
 */
export async function signOutMemberEverywhereAction(memberUserId: string): Promise<LoginEditResult> {
  const { tenantId, userId } = await ownerCtx()
  if (!(await isMember(tenantId, memberUserId))) return { error: 'not_member' }
  const admin = createAdminClient()
  if (memberUserId !== userId && !(await onlyMemberHere(admin, memberUserId, tenantId))) {
    return { error: 'other_shops' }
  }
  const n = await endSignIns({
    userId: memberUserId,
    reason: memberUserId === userId ? 'everywhere' : 'by_owner',
    byUserId: userId,
    tenantId,
  })
  if (n == null) return { error: 'generic' }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'user_tenants',
    recordId: memberUserId,
    changes: { kind: 'signed_out_everywhere', user_id: memberUserId, sign_ins_ended: n },
  })
  revalidatePath(`/team/${memberUserId}`)
  return { ok: true }
}
