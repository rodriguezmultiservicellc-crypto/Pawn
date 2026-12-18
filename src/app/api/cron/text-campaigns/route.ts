/**
 * Cron — send the stores' text campaigns (patches/0310, rule 83), every
 * minute. See src/lib/campaigns/send-server.ts. Safe to run twice at once:
 * text_campaign_claim skips locked rows and leases what it hands out (3
 * minutes, longer than this route may run); quiet hours, the marketing
 * registration and the credit are checked in the database.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only, like every cron here.
 */

import { NextRequest, NextResponse } from 'next/server'
import { authorizeCron } from '@/lib/cron/auth'
import { withCronLog } from '@/lib/cron/log'
import { runCampaignSends } from '@/lib/campaigns/send-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// Nothing new is claimed after 40 s; the last texts end well before 60 s.
export const maxDuration = 60

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  try {
    return NextResponse.json({ ok: true, ...(await runCampaignSends()) })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron.text-campaigns]', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('text-campaigns', handle)
