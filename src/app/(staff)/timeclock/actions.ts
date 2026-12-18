'use server'

/**
 * Time clock (patches/0330). The screen is open to whoever holds
 * 'team.timeclock' (or _manage) on the computer; a PIN names the person who
 * is clocking, and THAT person must hold 'team.timeclock' too. The database
 * (timeclock_punch / _fix / _void) keeps every rule again: staff only, one
 * open shift, no double tap, no overlap, fixes with a reason, never deleted.
 */

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { permissionsAt } from '@/lib/permissions/server'
import { matchPin } from '@/lib/auth/staff-logins-server'
import { isValidPin } from '@/lib/auth/username'
import { logAudit } from '@/lib/audit'
import { wallClockToUtc } from '@/lib/jurisdictions/rules'
import { loadTimeclockStore } from '@/lib/team/timeclock-server'
import { namesById } from '@/lib/team/staff-server'
import { timeclockErrorCode, type TimeclockError } from '@/lib/team/timeclock'

export type PunchResult =
  | { ok: true; action: 'in' | 'out'; name: string; at: string; since: string | null }
  | { ok: false; error: TimeclockError | 'wrong_pin' | 'locked' | 'pin_off' | 'no_permission' }

async function base() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('team.timeclock') && !ctx.can('team.timeclock_manage')) redirect('/dashboard')
  return { ctx, tenantId: ctx.tenantId }
}

async function punch(tenantId: string, userId: string, method: 'pin' | 'self', actor: string): Promise<PunchResult> {
  const { permissions } = await permissionsAt(createAdminClient(), userId, tenantId)
  if (!permissions.has('team.timeclock') && !permissions.has('team.timeclock_manage')) return { ok: false, error: 'no_permission' }
  const { data, error } = await createAdminClient().rpc('timeclock_punch', { p_tenant: tenantId, p_user: userId, p_method: method, p_actor: actor })
  if (error) return { ok: false, error: timeclockErrorCode(error.message) }
  const r = data as unknown as { action: 'in' | 'out'; shift_id: string; at: string; clock_in_at?: string }
  const name = (await namesById([userId])).get(userId) ?? '—'
  await logAudit({
    tenantId,
    userId: actor,
    action: 'create',
    tableName: 'time_shifts',
    recordId: r.shift_id,
    changes: { timeclock: r.action, person: userId, method, at: r.at },
  })
  revalidatePath('/timeclock')
  return { ok: true, action: r.action, name, at: r.at, since: r.clock_in_at ?? null }
}

/** Clock in or out with a counter PIN (the shared counter computer). */
export async function punchByPinAction(pin: string): Promise<PunchResult> {
  const { ctx, tenantId } = await base()
  if (typeof pin !== 'string' || !isValidPin(pin)) return { ok: false, error: 'wrong_pin' }
  const m = await matchPin(tenantId, pin, ctx.userId)
  if (m.status === 'locked') return { ok: false, error: 'locked' }
  if (m.status === 'off') return { ok: false, error: 'pin_off' }
  if (m.status !== 'ok') return { ok: false, error: m.status === 'error' ? 'failed' : 'wrong_pin' }
  return punch(tenantId, m.userId, 'pin', m.userId)
}

/** Clock the person signed in in or out. */
export async function punchSelfAction(): Promise<PunchResult> {
  const { ctx, tenantId } = await base()
  return punch(tenantId, ctx.userId, 'self', ctx.userId)
}

// ── A manager's fixes (team.timeclock_manage) ────────────────────────────────

export type FixResult = { ok: true } | { ok: false; error: TimeclockError | 'invalid' }

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/**
 * Add a missed shift (shiftId null) or change one — times typed on the
 * SHOP's clock. An empty clock-out keeps a shift open (only when changing).
 */
export async function fixShiftAction(input: {
  shiftId: string | null
  userId: string
  inDate: string
  inTime: string
  outDate: string
  outTime: string
  reason: string
}): Promise<FixResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId: actor } = await requirePermission(ctx.tenantId, 'team.timeclock_manage')
  if (!DATE.test(input.inDate) || !TIME.test(input.inTime)) return { ok: false, error: 'invalid' }
  const hasOut = input.outDate !== '' || input.outTime !== ''
  if (hasOut && (!DATE.test(input.outDate) || !TIME.test(input.outTime))) return { ok: false, error: 'invalid' }
  if (!/^[0-9a-f-]{36}$/i.test(input.userId) || (input.shiftId !== null && !/^[0-9a-f-]{36}$/i.test(input.shiftId))) {
    return { ok: false, error: 'invalid' }
  }
  let timezone: string
  try {
    timezone = (await loadTimeclockStore(ctx.tenantId)).timezone
  } catch {
    return { ok: false, error: 'failed' }
  }
  const inAt = wallClockToUtc(input.inDate, input.inTime, timezone)
  const outAt = hasOut ? wallClockToUtc(input.outDate, input.outTime, timezone) : null
  const { data, error } = await createAdminClient().rpc('timeclock_fix', {
    p_tenant: ctx.tenantId,
    p_actor: actor,
    p_shift: input.shiftId as string, // NULL = add a missed shift (the generated type says string)
    p_user: input.userId,
    p_in: inAt,
    p_out: outAt as string, // NULL = still open
    p_reason: input.reason,
  })
  if (error) return { ok: false, error: timeclockErrorCode(error.message) }
  await logAudit({
    tenantId: ctx.tenantId,
    userId: actor,
    action: 'update',
    tableName: 'time_shifts',
    recordId: String(data),
    changes: { timeclock: input.shiftId ? 'fixed' : 'added', person: input.userId, clock_in_at: inAt, clock_out_at: outAt, reason: input.reason },
  })
  revalidatePath('/timeclock')
  revalidatePath('/timeclock/hours')
  return { ok: true }
}

export async function voidShiftAction(input: { shiftId: string; reason: string }): Promise<FixResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId: actor } = await requirePermission(ctx.tenantId, 'team.timeclock_manage')
  if (!/^[0-9a-f-]{36}$/i.test(input.shiftId)) return { ok: false, error: 'invalid' }
  const { error } = await createAdminClient().rpc('timeclock_void', {
    p_tenant: ctx.tenantId,
    p_actor: actor,
    p_shift: input.shiftId,
    p_reason: input.reason,
  })
  if (error) return { ok: false, error: timeclockErrorCode(error.message) }
  await logAudit({
    tenantId: ctx.tenantId,
    userId: actor,
    action: 'update',
    tableName: 'time_shifts',
    recordId: input.shiftId,
    changes: { timeclock: 'voided', reason: input.reason },
  })
  revalidatePath('/timeclock')
  revalidatePath('/timeclock/hours')
  return { ok: true }
}

/** The day the store's work week starts (0 = Sunday … 6 = Saturday). */
export async function setWeekStartAction(day: number): Promise<FixResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId: actor } = await requirePermission(ctx.tenantId, 'team.timeclock_manage')
  if (!Number.isInteger(day) || day < 0 || day > 6) return { ok: false, error: 'invalid' }
  const { data, error } = await createAdminClient()
    .from('settings')
    .update({ timeclock_week_start: day })
    .eq('tenant_id', ctx.tenantId)
    .select('tenant_id')
  if (error || !data?.length) return { ok: false, error: 'failed' }
  await logAudit({ tenantId: ctx.tenantId, userId: actor, action: 'update', tableName: 'settings', recordId: ctx.tenantId, changes: { timeclock_week_start: day } })
  revalidatePath('/timeclock/hours')
  return { ok: true }
}
