/**
 * Cron — the daily check of connected social accounts (patches/0335): asks
 * Meta for each store's Instagram account and for Sol's own (patches/0337). A token Meta refuses marks the
 * account "needs reconnect" (shown on Settings → Instagram); a network error
 * changes nothing. See src/lib/social/channels-server.ts.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only, like every cron here.
 */

import { NextRequest, NextResponse } from 'next/server'
import { authorizeCron } from '@/lib/cron/auth'
import { withCronLog } from '@/lib/cron/log'
import { checkSocialChannels } from '@/lib/social/channels-server'
import { sweepPlatformPhotos } from '@/lib/social/platform-server'
import { metaAppConfig } from '@/lib/social/config'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  // Sol's Meta app is not set up: nothing is connected, nothing to ask.
  if (!metaAppConfig()) return NextResponse.json({ ok: true, skipped: 'not_set_up' })
  try {
    const summary = await checkSocialChannels()
    // Housekeeping: photos uploaded on Admin > Instagram that no post used.
    const photosRemoved = await sweepPlatformPhotos()
    return NextResponse.json({ ok: true, ...summary, photosRemoved })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron.social-channel-check]', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('social-channel-check', handle)
