'use server'

import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireStaff } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { logAudit } from '@/lib/audit'
import { clearPin, matchPin, setPin, setUsername, type PinResult, type UsernameResult } from '@/lib/auth/staff-logins-server'
import {
  currentSessionId,
  endSignIns,
  listSignIns,
} from '@/lib/auth/sign-in-devices-server'
import type { SignInDevice } from '@/lib/auth/sign-in-devices'

/**
 * The signed-in person's own sign-in (username, PIN at this shop) and the
 * counter's "Switch clerk" (patches/0195). Any staff member, for THEMSELVES;
 * someone else's is the owner's, on Team (team/login-actions.ts).
 */

export type SwitchResult = { ok: true; same: boolean } | { error: 'wrong' | 'locked' | 'off' | 'generic' }

/**
 * Switch this browser to whoever owns the PIN. Only from a session that is
 * already staff at the active shop, only while the shop has the PIN switch
 * on, only to an active staff member of that shop (staff_pin_match). The
 * new session is made on the server: a one-time sign-in token for that
 * person, verified at once — no email is sent, nothing reaches the browser
 * but the session cookies.
 */
export async function switchClerkAction(pin: string): Promise<SwitchResult> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { error: 'generic' }
  await requireStaff(ctx.tenantId)
  if (typeof pin !== 'string') return { error: 'wrong' }

  const m = await matchPin(ctx.tenantId, pin.trim(), ctx.userId)
  if (m.status === 'error') return { error: 'generic' }
  if (m.status !== 'ok') return { error: m.status }
  if (m.userId === ctx.userId) return { ok: true, same: true }

  const admin = createAdminClient()
  const { data: u, error: uErr } = await admin.auth.admin.getUserById(m.userId)
  const email = u?.user?.email
  if (uErr || !email) {
    console.error('[switchClerk] account read failed', uErr?.message)
    return { error: 'generic' }
  }
  const { data: link, error: lErr } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  const tokenHash = link?.properties?.hashed_token
  if (lErr || !tokenHash) {
    console.error('[switchClerk] sign-in token failed', lErr?.message)
    return { error: 'generic' }
  }
  const supabase = await createClient()
  const leaving = (await supabase.auth.getSession()).data.session?.access_token ?? null
  const { error: vErr } = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash: tokenHash })
  if (vErr) {
    console.error('[switchClerk] sign-in failed', vErr.message)
    return { error: 'generic' }
  }
  // The clerk leaving: their sign-in on THIS device ends (patches/0225) — it
  // would stay open, unused, on their list of devices. Only once the new
  // one worked, so a failed switch never leaves the counter signed out.
  if (leaving) {
    const { error: oErr } = await admin.auth.admin.signOut(leaving, 'local')
    if (oErr) console.error('[switchClerk] old sign-in not ended', oErr.message)
  }

  await logAudit({
    tenantId: ctx.tenantId,
    userId: m.userId,
    action: 'update',
    tableName: 'user_tenants',
    recordId: m.userId,
    changes: { kind: 'clerk_switch', from_user_id: ctx.userId, to_user_id: m.userId },
  })
  return { ok: true, same: false }
}

/** Your own username (null = remove it). */
export async function setMyUsernameAction(username: string | null): Promise<UsernameResult> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { error: 'generic' }
  await requireStaff(ctx.tenantId)
  const r = await setUsername(createAdminClient(), ctx.userId, username)
  if ('ok' in r) {
    await logAudit({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      action: 'update',
      tableName: 'profiles',
      recordId: ctx.userId,
      changes: { kind: 'username', username: username ? username.trim().toLowerCase() : null },
    })
    revalidatePath('/team')
  }
  return r
}

/** Your own PIN at the active shop (null = remove it). */
export async function setMyPinAction(pin: string | null): Promise<PinResult> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { error: 'generic' }
  await requireStaff(ctx.tenantId)
  const r =
    pin == null
      ? (await clearPin(ctx.tenantId, ctx.userId))
        ? ({ ok: true } as const)
        : ({ error: 'generic' } as const)
      : await setPin({ tenantId: ctx.tenantId, userId: ctx.userId, pin, actorId: ctx.userId })
  if ('ok' in r) {
    // The PIN itself is never logged.
    await logAudit({
      tenantId: ctx.tenantId,
      userId: ctx.userId,
      action: 'update',
      tableName: 'staff_pins',
      recordId: ctx.userId,
      changes: { kind: pin == null ? 'pin_removed' : 'pin_set', user_id: ctx.userId },
    })
    revalidatePath('/team')
  }
  return r
}

// ── Your devices (patches/0225) ─────────────────────────────────────────────

export type MySignIns = { devices: SignInDevice[] } | { error: 'generic' }

/** Where you are signed in right now. */
export async function mySignInsAction(): Promise<MySignIns> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { error: 'generic' }
  await requireStaff(ctx.tenantId)
  const current = await currentSessionId(ctx.supabase)
  return { devices: await listSignIns(ctx.userId, current) }
}

/** Sign yourself out on every device, this one too. */
export async function signOutEverywhereAction(): Promise<{ ok: true } | { error: 'generic' }> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { error: 'generic' }
  await requireStaff(ctx.tenantId)
  const n = await endSignIns({ userId: ctx.userId, reason: 'everywhere', byUserId: ctx.userId, tenantId: ctx.tenantId })
  if (n == null) return { error: 'generic' }
  await logAudit({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    action: 'update',
    tableName: 'profiles',
    recordId: ctx.userId,
    changes: { kind: 'signed_out_everywhere', user_id: ctx.userId, sign_ins_ended: n },
  })
  return { ok: true }
}
