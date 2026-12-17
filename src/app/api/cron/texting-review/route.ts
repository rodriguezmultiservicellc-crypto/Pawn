/**
 * Cron — "Set up texting" review status (patches/0301). Daily: for every
 * store whose setup waits on carriers, reads its brand or campaign review at
 * Twilio (read-only) and moves the setup on: brand approved → ready for the
 * superadmin's Continue; campaign verified → approved; failed → stopped with
 * Twilio's reason (runNextStep with gateOnly, src/lib/twilio/onboarding-server.ts).
 * A setup that could not be read answers 502 so System health shows it.
 */

import { NextResponse, type NextRequest } from 'next/server'
import { withCronLog } from '@/lib/cron/log'
import { refreshWaitingSetups } from '@/lib/twilio/onboarding-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// withCronLog checks the cron secret first.
async function handle(_req: NextRequest) {
  try {
    const result = await refreshWaitingSetups()
    return NextResponse.json({ ok: result.errors === 0, ...result }, { status: result.errors === 0 ? 200 : 502 })
  } catch (e) {
    console.error('[cron texting-review]', e instanceof Error ? e.message : e)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('texting-review', handle)
