import { NextResponse, type NextRequest } from 'next/server'
import { signInStatus } from '@/lib/auth/sign-in-devices-server'

export const dynamic = 'force-dynamic'

/**
 * Is this sign-in still open, and if not why (patches/0225) — asked by the
 * staff screens' SessionWatcher. Under /api so the proxy never redirects it:
 * it is asked exactly when the sign-in may be gone. Answers only for the
 * sign-in id given (a random 128-bit id the browser holds) and only with
 * one word: alive / other_device / everywhere / by_owner / deactivated / gone.
 */
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id') ?? ''
  const status = await signInStatus(id)
  return NextResponse.json({ status }, { headers: { 'Cache-Control': 'no-store' } })
}
