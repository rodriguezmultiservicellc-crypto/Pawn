/**
 * Usernames and counter PINs on the server (patches/0195). Every write and
 * every PIN check goes through here, with the service role, AFTER the caller
 * checked who may do it:
 *
 *   - sign-in by username ............ anyone at /login (no session yet)
 *   - your own username / PIN ........ any staff member, for themselves
 *   - someone else's username / PIN /
 *     password, the shop's PIN switch  owner / chain_admin (the team is an
 *                                      owner power, rule 56)
 *
 * An owner may change another person's USERNAME or PASSWORD only when that
 * person belongs to no other shop (`onlyMemberHere`): an account is global,
 * and the owner of one shop must never take over a login another shop
 * uses. A password is set only on a username-only account (no real email
 * to reset it from). A PIN is per shop, so the owner may set any member's.
 */

import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { isValidPin, isValidUsername, normalizeUsername } from '@/lib/auth/username'

type Admin = SupabaseClient<Database>

/** The email behind a username, or null (unknown, or no account). */
export async function emailForUsername(raw: string): Promise<string | null> {
  const username = normalizeUsername(raw)
  if (!isValidUsername(username)) return null
  const admin = createAdminClient()
  const { data, error } = await admin.from('profiles').select('id').eq('username', username).maybeSingle()
  if (error) throw new Error(`username lookup failed: ${error.message}`)
  if (!data) return null
  const { data: u, error: uErr } = await admin.auth.admin.getUserById(data.id)
  if (uErr) throw new Error(`account lookup failed: ${uErr.message}`)
  return u.user?.email ?? null
}

export type UsernameResult = { ok: true } | { error: 'bad_username' | 'username_taken' | 'generic' }

/** Set (or clear, with null) a person's username. */
export async function setUsername(admin: Admin, userId: string, raw: string | null): Promise<UsernameResult> {
  const username = raw == null || raw.trim() === '' ? null : normalizeUsername(raw)
  if (username != null && !isValidUsername(username)) return { error: 'bad_username' }
  const { error } = await admin.from('profiles').upsert({ id: userId, username }, { onConflict: 'id' })
  if (error) {
    if (error.code === '23505') return { error: 'username_taken' }
    if (error.code === '23514') return { error: 'bad_username' }
    console.error('[logins] username save failed', error.message)
    return { error: 'generic' }
  }
  return { ok: true }
}

export type PinResult = { ok: true } | { error: 'bad_pin' | 'pin_taken' | 'not_member' | 'generic' }

/** Set a person's PIN at a shop. */
export async function setPin(args: { tenantId: string; userId: string; pin: string; actorId: string }): Promise<PinResult> {
  if (!isValidPin(args.pin)) return { error: 'bad_pin' }
  const { data, error } = await createAdminClient().rpc('staff_pin_set', {
    p_tenant: args.tenantId,
    p_user: args.userId,
    p_pin: args.pin,
    p_actor: args.actorId,
  })
  if (error) {
    console.error('[logins] pin save failed', error.message)
    return { error: 'generic' }
  }
  if (data === 'ok') return { ok: true }
  if (data === 'taken') return { error: 'pin_taken' }
  if (data === 'not_member') return { error: 'not_member' }
  return { error: 'bad_pin' }
}

/** Remove a person's PIN at a shop. */
export async function clearPin(tenantId: string, userId: string): Promise<boolean> {
  const { error } = await createAdminClient().from('staff_pins').delete().eq('tenant_id', tenantId).eq('user_id', userId)
  if (error) console.error('[logins] pin clear failed', error.message)
  return !error
}

export type PinMatch =
  | { status: 'ok'; userId: string }
  | { status: 'wrong' | 'locked' | 'off' | 'error' }

/** Whose PIN is this at the shop? Logs the try (patches/0195). */
export async function matchPin(tenantId: string, pin: string, deviceUserId: string): Promise<PinMatch> {
  const { data, error } = await createAdminClient().rpc('staff_pin_match', {
    p_tenant: tenantId,
    p_pin: pin,
    p_device_user: deviceUserId,
  })
  if (error) {
    console.error('[logins] pin match failed', error.message)
    return { status: 'error' }
  }
  const r = (data ?? {}) as { status?: string; user_id?: string }
  if (r.status === 'ok' && r.user_id) return { status: 'ok', userId: r.user_id }
  if (r.status === 'locked' || r.status === 'off') return { status: r.status }
  return { status: 'wrong' }
}

/** Does this person belong to this shop and no other? (A failed read = no.) */
export async function onlyMemberHere(admin: Admin, userId: string, tenantId: string): Promise<boolean> {
  const { data, error } = await admin.from('user_tenants').select('tenant_id').eq('user_id', userId)
  if (error) {
    console.error('[logins] membership read failed', error.message)
    return false
  }
  const rows = data ?? []
  return rows.length > 0 && rows.every((r) => r.tenant_id === tenantId)
}

/** A shop's PIN switch: is it on, and who has a PIN there. */
export async function loadPinState(tenantId: string): Promise<{ enabled: boolean; withPin: Set<string> }> {
  const admin = createAdminClient()
  const [s, p] = await Promise.all([
    admin.from('settings').select('counter_pin_enabled').eq('tenant_id', tenantId).maybeSingle(),
    admin.from('staff_pins').select('user_id').eq('tenant_id', tenantId),
  ])
  if (s.error) console.error('[logins] settings read failed', s.error.message)
  if (p.error) console.error('[logins] pins read failed', p.error.message)
  return { enabled: s.data?.counter_pin_enabled === true, withPin: new Set((p.data ?? []).map((r) => r.user_id)) }
}
