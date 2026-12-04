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

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function GET(req: NextRequest) {
  const expected = process.env.CRON_SECRET
  if (!expected || req.headers.get('authorization') !== `Bearer ${expected}`) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  const summary = await runDueExports()
  return NextResponse.json(summary)
}
