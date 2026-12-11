/**
 * Cron — the daily System health checkup (patches/0234). Runs the same
 * checks as Admin > System health, keeps them in health_runs, emails Sol
 * Pawn's contact when one is critical, and removes job-log rows older than
 * 14 days. Auth: the cron secret (withCronLog answers 401 without it).
 */

import { NextResponse } from 'next/server'
import { recordHealthRun } from '@/lib/health/checks-server'
import { withCronLog } from '@/lib/cron/log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

async function handle() {
  const result = await recordHealthRun('cron')
  return NextResponse.json({ ok: true, ...result })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('health-check', handle)
