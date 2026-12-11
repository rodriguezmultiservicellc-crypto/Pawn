/**
 * Cron — data exports (patches/0201). Backstop for the export the request
 * starts right away (after()): fails a run that died (still "running" after
 * 20 min) and builds the oldest queued export, one per call.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only, like every cron here.
 * Cadence (vercel.json): every 10 minutes.
 */

import { NextRequest, NextResponse } from 'next/server'
import { runDueExports } from '@/lib/data-export/server'
import { withCronLog } from '@/lib/cron/log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handle(req: NextRequest) {
  const expected = process.env.CRON_SECRET
  if (!expected || req.headers.get('authorization') !== `Bearer ${expected}`) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  const summary = await runDueExports()
  return NextResponse.json(summary)
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('data-exports', handle)
