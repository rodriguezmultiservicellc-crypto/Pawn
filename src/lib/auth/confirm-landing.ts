import { safeNextPath } from './safe-next'

/**
 * Where a sign-in email link lands after /auth/confirm signed the person in
 * (Eddy, 2026-12-09: the emails link to OUR domain, not supabase.co, so they
 * are not marked as spam).
 *
 * `redirectTo` is the address the sign-in request asked for (Supabase's
 * {{ .RedirectTo }}). Only its PATH is used — whatever host it names, the
 * person stays on this site. The pages that used to receive the token
 * (/magic-link, /auth/callback, /login) only pass it on to their own `next`,
 * so the landing is that `next`. Everything goes through safeNextPath.
 */
const TOKEN_PAGES = new Set(['/magic-link', '/auth/callback', '/login'])

export function confirmLanding(redirectTo: string | null | undefined, fallback: string): string {
  if (!redirectTo) return fallback
  let u: URL
  try {
    u = new URL(redirectTo, 'https://this-site.invalid')
  } catch {
    return fallback
  }
  const path = TOKEN_PAGES.has(u.pathname) ? u.searchParams.get('next') : u.pathname + u.search
  return safeNextPath(path, fallback)
}

/**
 * Where /auth/confirm sends a link that failed (expired, used, bad): the
 * portal's own sign-in for a portal link (its landing is a portal path) —
 * on a shop's own portal address the staff /login does not exist — else
 * the staff sign-in. A path on this site, like the landing.
 */
export function confirmErrorPath(redirectTo: string | null | undefined): string {
  const landing = confirmLanding(redirectTo, '/')
  const path = landing.split(/[?#]/)[0]
  const portal =
    path === '/portal' || path.startsWith('/portal/') || path === '/api/portal' || path.startsWith('/api/portal/')
  return portal ? '/portal/login?error=session_expired' : '/login?error=link_expired'
}

/** The email link types /auth/confirm accepts. */
export const CONFIRM_TYPES = ['recovery', 'magiclink', 'invite', 'signup', 'email', 'email_change'] as const
export type ConfirmType = (typeof CONFIRM_TYPES)[number]

export function confirmTypeOf(raw: string | null): ConfirmType | null {
  return CONFIRM_TYPES.includes(raw as ConfirmType) ? (raw as ConfirmType) : null
}

/** After a password-reset link the person sets a new password. */
export function confirmFallback(type: ConfirmType): string {
  return type === 'recovery' || type === 'invite' ? '/set-password' : '/'
}
