/**
 * Cron — the WooCommerce order poll, every 5 minutes (patches/0283, rule 73):
 * the orders changed on each connected site since the last run; a paid one
 * Sol does not have becomes a sale (or Needs attention) through the same
 * channel_order_ingest() a webhook uses. See
 * src/lib/channels/woocommerce/poll-server.ts.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only, like every cron here.
 */

import { NextRequest, NextResponse } from 'next/server'
import { authorizeCron } from '@/lib/cron/auth'
import { withCronLog } from '@/lib/cron/log'
import { pollWooChannels } from '@/lib/channels/woocommerce/poll-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  try {
    const sum = await pollWooChannels(Date.now() + 90_000)
    // A channel that could not be read fails the run (System health shows it).
    return NextResponse.json({ ok: sum.failed === 0, ...sum }, { status: sum.failed === 0 ? 200 : 500 })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron.channel-poll]', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('channel-poll', handle)
