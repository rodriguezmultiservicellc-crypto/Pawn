/**
 * Cron — read Tocoloro's website style catalog into Sol's cache (patches/0257).
 * Daily. No address configured (TOCOLORO_STYLE_CATALOG_URL) = a no-op, 200.
 * A failed read changes nothing in the catalog (last_error is kept, System
 * health shows it) and answers 502 so the job shows as failing.
 */

import { NextResponse, type NextRequest } from 'next/server'
import { withCronLog } from '@/lib/cron/log'
import { refreshStyleCatalog } from '@/lib/storefront/style-catalog-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// withCronLog checks the cron secret first.
async function handle(_req: NextRequest) {
  const result = await refreshStyleCatalog()
  if (result.status === 'failed') return NextResponse.json({ ok: false, error: result.error }, { status: 502 })
  return NextResponse.json({ ok: true, ...result })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('style-catalog', handle)
