import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  deviceName,
  isSessionStatus,
  sessionIdOfToken,
  UUID,
  type SignInDevice,
  type SessionEndReason,
  type SessionStatus,
} from './sign-in-devices'

export type { SignInDevice }

/**
 * Sign-ins on devices (patches/0225) — the only code that calls the
 * sessions_* functions. Service role: every caller checks who may do it
 * first (yourself, or the owner on Team).
 */

/** The sign-in this request rides on (after getUser() said it is good). */
export async function currentSessionId(supabase: SupabaseClient): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  return sessionIdOfToken(data.session?.access_token)
}

export async function listSignIns(userId: string, currentId: string | null): Promise<SignInDevice[]> {
  const { data, error } = await createAdminClient().rpc('sessions_list', { p_user: userId })
  if (error) {
    console.error('[sign-ins] list failed', error.message)
    return []
  }
  return (data ?? []).map((s) => ({
    id: s.id,
    signedInAt: s.signed_in_at,
    lastActiveAt: s.last_active_at,
    ip: s.ip,
    current: s.id === currentId,
    ...deviceName(s.user_agent),
  }))
}

/** End a person's sign-ins: all, or all but `keep`. How many ended, or null on failure. */
export async function endSignIns(args: {
  userId: string
  keep?: string | null
  reason: SessionEndReason
  byUserId: string | null
  tenantId: string | null
}): Promise<number | null> {
  const { data, error } = await createAdminClient().rpc('sessions_end', {
    p_user: args.userId,
    p_keep: args.keep ?? undefined,
    p_reason: args.reason,
    p_by: args.byUserId ?? undefined,
    p_tenant: args.tenantId ?? undefined,
  })
  if (error) {
    console.error('[sign-ins] end failed', error.message)
    return null
  }
  return data ?? 0
}

/** Is this sign-in still open, and if not, why. */
export async function signInStatus(sessionId: string): Promise<SessionStatus | null> {
  if (!UUID.test(sessionId)) return null
  const { data, error } = await createAdminClient().rpc('session_status', { p_session: sessionId })
  if (error) {
    console.error('[sign-ins] status failed', error.message)
    return null
  }
  return isSessionStatus(data) ? data : null
}
