/**
 * Cron — reset the Storefront API SANDBOX every night (patches/0267): the demo
 * shop "Sol Demo Jewelers" only. Unpaid demo orders are released (their Stripe
 * TEST session expired first), its sales voided and its pieces back for sale,
 * demo websites' webhooks older than a week removed (resetSandbox). No demo
 * shop = nothing to do. A failed read, or an order that could not be released,
 * answers 500 so System health shows it.
 */

import { NextResponse, type NextRequest } from 'next/server'
import { withCronLog } from '@/lib/cron/log'
import { resetSandbox } from '@/lib/storefront/sandbox-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// withCronLog checks the cron secret first.
async function handle(_req: NextRequest) {
  const report = await resetSandbox()
  return NextResponse.json({ ok: report.orderFailures === 0, ...report }, { status: report.orderFailures === 0 ? 200 : 500 })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('storefront-sandbox-reset', handle)
