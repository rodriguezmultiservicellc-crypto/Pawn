/**
 * Cron — the card part of returns (patches/0212). Sends to Stripe each card
 * refund whose shop day has ended (send_after); a return undone before then
 * never reaches the card. See src/lib/pos/return-card-refunds-server.ts.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only, like every cron here.
 * Cadence (vercel.json): every hour at :07 — each shop's midnight is reached
 * within the hour, whatever its timezone.
 */

import { NextRequest, NextResponse } from 'next/server'
import { sendDueReturnCardRefunds } from '@/lib/pos/return-card-refunds-server'
import { withCronLog } from '@/lib/cron/log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handle(req: NextRequest) {
  const expected = process.env.CRON_SECRET
  if (!expected || req.headers.get('authorization') !== `Bearer ${expected}`) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  const summary = await sendDueReturnCardRefunds()
  return NextResponse.json(summary)
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('return-card-refunds', handle)
