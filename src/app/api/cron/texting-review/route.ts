/**
 * Cron — "Set up texting" (patches/0301). HOURLY (Eddy, 2026-12-17: make it
 * easier): every submitted setup that is running or waiting on a review is
 * carried as far as it can go (advanceSetup — reviews read, and the steps after
 * a passed review run without a Continue). Sol's contact is emailed when a
 * store stops or is approved. A setup that could not be read answers 502 so
 * System health shows it.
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
