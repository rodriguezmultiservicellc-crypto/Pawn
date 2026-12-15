/**
 * Cron — the Sales CRM's automatic follow-ups (patches/0251; CLAUDE.md
 * rule 68). Once a day, for every store with the Sales CRM on: birthdays and
 * saved dates coming, thank-yous after a sale, custom quotes with no answer,
 * layaways paid off, wish-list pieces in stock or cheaper, opportunities going
 * cold. It ADDS follow-ups to the salespeople's lists; it never texts or
 * emails anyone. See src/lib/clienteling/auto-followups-server.ts.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` (withCronLog refuses anything
 * else before this runs). Cadence (vercel.json): 11:30 UTC — before any US
 * store opens, so each store's "today" is its new day. A rule that could not
 * be read answers 500 after every other rule and store ran, so Admin > System
 * health shows the job failing with the reason.
 */

import { NextResponse } from 'next/server'
import { runAutoFollowups } from '@/lib/clienteling/auto-followups-server'
import { withCronLog } from '@/lib/cron/log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handle() {
  const run = await runAutoFollowups()
  // What failed comes FIRST: withCronLog keeps only the first 500 characters of a failing answer.
  const failed = run.stores.flatMap((s) => s.failed.map((f) => ({ tenantId: s.tenantId, ...f })))
  return NextResponse.json({ failures: run.failures, failed, stores: run.stores }, { status: run.failures > 0 ? 500 : 200 })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('clienteling-followups', handle)
