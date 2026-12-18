/**
 * Cron — the day-before reminder of Sales CRM appointments (patches/0327).
 * Hourly: each scheduled appointment starting tomorrow in its store's day is
 * claimed ONCE and reminded through dispatchMessage (rule 39). See
 * src/lib/clienteling/appointment-reminders-server.ts.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` (withCronLog refuses anything
 * else before this runs).
 */

import { NextResponse } from 'next/server'
import { runAppointmentReminders } from '@/lib/clienteling/appointment-reminders-server'
import { withCronLog } from '@/lib/cron/log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handle() {
  const run = await runAppointmentReminders()
  return NextResponse.json(run, { status: run.failures > 0 ? 500 : 200 })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('appointment-reminders', handle)
