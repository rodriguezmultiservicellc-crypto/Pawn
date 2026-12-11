/**
 * Cron — send the day's tickets to LeadsOnline (Eddy, 2026-12-01).
 *
 * Every active shop with its LeadsOnline login set up: each pawn / buy of
 * the last 14 days that LeadsOnline does not have yet in the shop's
 * environment (Sandbox | Production) is sent through the Send button's own
 * path (lib/leadsonline/nightly-send.ts). Scheduled BEFORE the No
 * Transactions Day job, after midnight in every US timezone.
 *
 * Production stays OFF while the shop also reports from xPawn (CLAUDE.md
 * rule 34) — this job sends to whatever environment the shop chose.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only.
 */

import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendNightlyTickets } from '@/lib/leadsonline/nightly-send'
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

  const admin = createAdminClient()
  const { data: rows, error } = await admin
    .from('settings')
    .select('tenant_id, tenants!inner(is_active)')
    .not('leadsonline_api_store_id', 'is', null)
    .not('leadsonline_api_username', 'is', null)
    .eq('tenants.is_active', true)
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 502 })

  const summary: Array<{ tenant_id: string; env?: string; sent: number; failed: number; skipped?: string }> = []
  for (const { tenant_id } of rows ?? []) {
    try {
      const r = await sendNightlyTickets(tenant_id)
      if (!r.ok) {
        summary.push({ tenant_id, sent: 0, failed: 0, skipped: r.error })
        continue
      }
      const sent = r.results.filter((x) => x.ok).length
      summary.push({ tenant_id, env: r.env, sent, failed: r.results.length - sent })
    } catch (err) {
      summary.push({ tenant_id, sent: 0, failed: 0, skipped: err instanceof Error ? err.message : 'failed' })
    }
  }
  return NextResponse.json({ ok: true, tenants: summary })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('leadsonline-send-tickets', handle)
