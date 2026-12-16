/**
 * Cron — deliver the pings to shops' websites (patches/0254), every minute.
 * See src/lib/storefront/deliver-server.ts. Safe to run twice at once:
 * claims skip locked rows and lease what they take (2 minutes, longer than
 * this route may run).
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only, like every cron here.
 */

import { NextRequest, NextResponse } from 'next/server'
import { authorizeCron } from '@/lib/cron/auth'
import { withCronLog } from '@/lib/cron/log'
import { deliverDueEvents } from '@/lib/storefront/deliver-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// Nothing new starts after 40 s; a request started then ends by 50 s.
export const maxDuration = 60

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  try {
    return NextResponse.json({ ok: true, ...(await deliverDueEvents()) })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron.storefront-deliver]', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('storefront-deliver', handle)
