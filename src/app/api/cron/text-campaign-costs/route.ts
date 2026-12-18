/**
 * Cron — the text campaign COST CHECK (patches/0314), hourly. Reads back from
 * Twilio what each campaign text really counted and cost, and each day's
 * carrier fees. See src/lib/campaigns/cost-server.ts. Safe to run twice: a
 * text is recorded once (text_campaign_cost_record), a day is an upsert.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only, like every cron here.
 */

import { NextRequest, NextResponse } from 'next/server'
import { authorizeCron } from '@/lib/cron/auth'
import { withCronLog } from '@/lib/cron/log'
import { runCostCheck } from '@/lib/campaigns/cost-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  try {
    return NextResponse.json({ ok: true, ...(await runCostCheck()) })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron.text-campaign-costs]', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('text-campaign-costs', handle)
