/**
 * Cron — read Tocoloro's website style catalog into Sol's cache (patches/0257),
 * then check every shop's Websites add-on items on Stripe against what Sol
 * bills (`reconcileAddons`). Daily.
 * - No catalog address configured (TOCOLORO_STYLE_CATALOG_URL) = the catalog
 *   part is a no-op. A failed read changes nothing in the catalog (last_error
 *   is kept, System health shows it).
 * - The reconcile runs either way (it needs no new catalog): what a failed
 *   removal left on Stripe is removed, what a lost race left off is added for
 *   a shop that may add. Every change is an audit row.
 * Either part failing answers 502 so the job shows as failing.
 */

import { NextResponse, type NextRequest } from 'next/server'
import { withCronLog } from '@/lib/cron/log'
import { refreshStyleCatalog } from '@/lib/storefront/style-catalog-server'
import { reconcileAddons } from '@/lib/saas/addons-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

// withCronLog checks the cron secret first.
async function handle(_req: NextRequest) {
  const result = await refreshStyleCatalog()
  let addons: Awaited<ReturnType<typeof reconcileAddons>> | { error: string }
  try {
    addons = await reconcileAddons()
  } catch (e) {
    addons = { error: e instanceof Error ? e.message.slice(0, 200) : 'reconcile_failed' }
  }
  const addonsFailed = 'error' in addons || addons.failed > 0
  if (result.status === 'failed' || addonsFailed) {
    return NextResponse.json(
      { ok: false, ...(result.status === 'failed' ? { error: result.error } : {}), catalog: result, addons },
      { status: 502 },
    )
  }
  return NextResponse.json({ ok: true, ...result, addons })
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('style-catalog', handle)
