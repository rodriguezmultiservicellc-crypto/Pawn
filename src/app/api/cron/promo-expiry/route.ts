/**
 * Cron — the promo's months are over for a store without both reviews
 * (patches/0289): its subscription moves to the list price and the promo is
 * turned off (`endExpiredPromos`, src/lib/saas/promo-expiry-server.ts). Daily.
 * A store that failed is tried again the next day; any failure answers 502 so
 * System health shows it.
 */

import { NextResponse, type NextRequest } from 'next/server'
import { withCronLog } from '@/lib/cron/log'
import { endExpiredPromos } from '@/lib/saas/promo-expiry-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// withCronLog checks the cron secret first.
async function handle(_req: NextRequest) {
  const result = await endExpiredPromos()
  return NextResponse.json({ ok: result.failed === 0, ...result }, { status: result.failed === 0 ? 200 : 502 })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('promo-expiry', handle)
