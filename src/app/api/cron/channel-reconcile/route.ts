/**
 * Cron — the nightly sales channel check (patches/0276, rule 73): Shopify's and
 * WooCommerce's webhooks made again when missing, every live listing compared with Sol,
 * drift reported on the channel (Settings → Integrations → the channel) and what
 * Sol owns sent again. See src/lib/channels/shopify/reconcile-server.ts and
 * src/lib/channels/woocommerce/reconcile-server.ts (patches/0283).
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` only, like every cron here.
 */

import { NextRequest, NextResponse } from 'next/server'
import { authorizeCron } from '@/lib/cron/auth'
import { withCronLog } from '@/lib/cron/log'
import { reconcileShopifyChannels } from '@/lib/channels/shopify/reconcile-server'
import { reconcileWooChannels } from '@/lib/channels/woocommerce/reconcile-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

async function handle(req: NextRequest) {
  if (!authorizeCron(req)) {
    return new NextResponse('unauthorized', { status: 401 })
  }
  try {
    const deadline = Date.now() + 240_000
    const shopify = await reconcileShopifyChannels(deadline)
    const woocommerce = await reconcileWooChannels(deadline)
    const failed = shopify.failed + woocommerce.failed
    // A channel that could not be checked fails the run (System health shows it).
    return NextResponse.json({ ok: failed === 0, shopify, woocommerce }, { status: failed === 0 ? 200 : 500 })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[cron.channel-reconcile]', message)
    return NextResponse.json({ ok: false, error: message }, { status: 500 })
  }
}

// Every run is logged for Admin > System health (patches/0234).
export const GET = withCronLog('channel-reconcile', handle)
