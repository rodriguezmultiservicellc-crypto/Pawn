/**
 * Cron — send the sales channels' outbox (patches/0275), every minute:
 * products published, quantities after a sale or a hold ("gone"), listings
 * taken off. See src/lib/channels/outbox-server.ts. Safe to run twice at
 * once: claims skip locked rows and lease what they take (2 minutes, longer
 * than this route may run). A counter sale also kicks its own shop's rows at
 * once, so "gone" never waits for this run.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only, like every cron here.
 */

import { NextRequest, NextResponse } from 'next/server'
import { authorizeCron } from '@/lib/cron/auth'
import { withCronLog } from '@/lib/cron/log'
import { drainChannelOutbox } from '@/lib/channels/outbox-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// Nothing new starts after 40 s.
export const maxDuration = 60

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  try {
    return NextResponse.json({ ok: true, ...(await drainChannelOutbox({ deadlineMs: Date.now() + 40_000 })) })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron.channel-outbox]', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('channel-outbox', handle)
