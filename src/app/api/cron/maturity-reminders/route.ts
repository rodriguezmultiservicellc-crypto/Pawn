/**
 * Cron — pawn-loan reminders + final notice before forfeiture.
 *
 * For every active pawn tenant, evaluates the tenant's comm_automations
 * config (patches/0050; code defaults when unset) against its open loans:
 * due-date reminders at configurable offsets, and a final notice N days
 * before the statutory forfeiture date (patches/0048). Every send claims a
 * unique key in comm_automation_sends first, so a message goes out once
 * per loan / step / due date — re-runs and retries are safe. "Today" is
 * the shop's local date.
 */

import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { authorizeCron } from '@/lib/cron/auth'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import {
  loadAutomationConfigs,
  runLoanAutomations,
  type RunCounts,
} from '@/lib/comms/automation-runner'
import { withCronLog } from '@/lib/cron/log'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) return new NextResponse('unauthorized', { status: 401 })

  const admin = createAdminClient()
  const { data: tenants } = await admin
    .from('tenants')
    .select('id')
    .eq('has_pawn', true)
    .eq('is_active', true)

  const total: RunCounts = { sent: 0, skipped: 0, failed: 0 }
  const errors: Array<{ tenantId: string; error: string }> = []

  for (const tenant of tenants ?? []) {
    try {
      const rules = await loadTenantRules(admin, tenant.id)
      const configs = await loadAutomationConfigs(admin, tenant.id)
      const counts = await runLoanAutomations({
        admin,
        tenantId: tenant.id,
        rules,
        configs,
        today: todayInTimezone(rules.timezone),
      })
      total.sent += counts.sent
      total.skipped += counts.skipped
      total.failed += counts.failed
    } catch (err) {
      errors.push({
        tenantId: tenant.id,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return NextResponse.json({ ok: errors.length === 0, ...total, errors })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('maturity-reminders', handle)
