/**
 * Cron — the social posting queue, every minute (patches/0336, rule 91):
 * queues new pieces for stores on "Post automatically", then publishes what
 * is due to each store's Instagram. See src/lib/social/publish-server.ts.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only, like every cron here.
 */

import { NextRequest, NextResponse } from 'next/server'
import { authorizeCron } from '@/lib/cron/auth'
import { withCronLog } from '@/lib/cron/log'
import { runSocialPublish } from '@/lib/social/publish-server'
import { metaAppConfig } from '@/lib/social/config'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  // Sol's Meta app is not set up: nothing is connected, nothing to publish.
  if (!metaAppConfig()) return NextResponse.json({ ok: true, skipped: 'not_set_up' })
  try {
    // Nothing new is started after 40 s (the function has 60).
    const summary = await runSocialPublish(Date.now() + 40_000)
    return NextResponse.json({ ok: true, ...summary })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron.social-publish]', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('social-publish', handle)
