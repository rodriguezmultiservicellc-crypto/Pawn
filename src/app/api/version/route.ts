import { NextResponse } from 'next/server'

/**
 * The version of the site that is LIVE right now (the same value the build
 * baked into NEXT_PUBLIC_APP_VERSION). UpdateWatcher asks it every few
 * minutes; a tab built from another version shows "Reload". No data, no auth.
 */
export const dynamic = 'force-dynamic'

export function GET() {
  const version = process.env.VERCEL_GIT_COMMIT_SHA || 'dev'
  return NextResponse.json({ version }, { headers: { 'Cache-Control': 'no-store' } })
}
