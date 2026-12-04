'use server'

import { createClient } from '@/lib/supabase/server'
import { emailForUsername } from '@/lib/auth/staff-logins-server'

/**
 * Sign in with a USERNAME and password (patches/0195). The email behind the
 * username is looked up here and never sent to the browser; the password is
 * checked by Supabase with the server client, which sets the session
 * cookies. Every failure is the same answer, so the page never tells
 * whether a username exists. (An email still signs in from the browser, as
 * before.)
 */
export async function signInWithUsernameAction(username: string, password: string): Promise<{ ok: true } | { error: 'invalid' }> {
  if (typeof username !== 'string' || typeof password !== 'string' || !password || password.length > 200) {
    return { error: 'invalid' }
  }
  let email: string | null
  try {
    email = await emailForUsername(username)
  } catch (e) {
    console.error('[login.username]', e instanceof Error ? e.message : e)
    return { error: 'invalid' }
  }
  if (!email) return { error: 'invalid' }
  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) return { error: 'invalid' }
  return { ok: true }
}
