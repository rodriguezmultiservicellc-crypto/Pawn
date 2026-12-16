import { redirect } from 'next/navigation'
import type { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { confirmErrorPath, confirmFallback, confirmLanding, confirmTypeOf } from '@/lib/auth/confirm-landing'

/**
 * The link in every sign-in email Supabase sends (password reset, magic link
 * — the templates are set with scripts/set-auth-emails.mjs): it points at OUR
 * domain, so the email's link matches its sender (Eddy, 2026-12-09: the
 * supabase.co link helped send them to spam).
 *
 * ?token_hash=…&type=…&next=<the RedirectTo the request asked for>. The token
 * is checked here on the server (verifyOtp sets the session cookie), then the
 * person lands on the path confirmLanding picks — never another site.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const tokenHash = params.get('token_hash')
  const type = confirmTypeOf(params.get('type'))
  // A portal link that failed goes back to the PORTAL's sign-in (on a shop's
  // own portal address the staff /login is not served — patches/0273).
  const failed = confirmErrorPath(params.get('next'))
  if (!tokenHash || !type) redirect(failed)

  const supabase = await createClient()
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
  if (error) redirect(failed)

  redirect(confirmLanding(params.get('next'), confirmFallback(type)))
}
