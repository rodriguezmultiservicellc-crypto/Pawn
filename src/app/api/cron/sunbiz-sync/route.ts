/**
 * Cron — Sunbiz leads (patches/0169, lib/sunbiz/). Reads the new daily
 * corporate files from the Florida DOS public SFTP (from the start date,
 * oldest first), matches company names against the keywords and adds the
 * hits to sunbiz_leads. Missed days are caught up on the next run.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only.
 */

import { NextRequest, NextResponse } from 'next/server'
import { runSunbizSync } from '@/lib/sunbiz/sync'
import { withCronLog } from '@/lib/cron/log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handle(req: NextRequest) {
  const auth = req.headers.get('authorization')
  const expected = process.env.CRON_SECRET
  if (!auth || !expected || auth !== `Bearer ${expected}`) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  const result = await runSunbizSync({ maxFiles: 10, budgetMs: 240_000 })
  return NextResponse.json(result, { status: result.ok ? 200 : 500 })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('sunbiz-sync', handle)
