import 'server-only'

/**
 * The nightly WooCommerce check (cron /api/cron/channel-reconcile, rule 66;
 * patches/0283). For every WooCommerce channel that is not disconnected:
 *
 * 1. Sol's webhooks — made again when missing, switched on again when
 *    WooCommerce turned one off after failed deliveries;
 * 2. every live listing, Sol vs the site (`compareWooListings`): product
 *    gone or in the trash, not published, another SKU, another price,
 *    another count;
 * 3. Sol is the master (the same `fixesFor` as Shopify): a count ABOVE
 *    Sol's → a quantity push; price / SKU / status → an upsert. A count BELOW
 *    Sol's is only reported (an order may be on its way — the poll brings it);
 * 4. the report on sales_channels.reconcile_report.
 *
 * A read that fails skips that channel and the run answers 500 (System
 * health) — never "no drift" (rule 53).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { queueFixes, wantedListings, writeReport } from '../reconcile-server'
import { fixesFor, type Drift } from '../shopify/ops'
import { loadWooChannel, wooCallFor, wooDeliveryUrl } from './connect-server'
import { compareWooListings, ensureWooWebhooks, wooProductsById, type WooListingForCheck } from './ops'
import { getTenantSecret } from '@/lib/secrets/vault'

const REPORT_DRIFT_MAX = 100

export type WooReconcileSummary = { channels: number; checked: number; drift: number; fixed: number; failed: number }

async function checkChannel(tenantId: string): Promise<{ checked: number; drift: number; fixed: number }> {
  const admin = createAdminClient()
  const row = await loadWooChannel(tenantId, admin)
  if (!row || row.status === 'disconnected') return { checked: 0, drift: 0, fixed: 0 }
  const call = await wooCallFor(tenantId, row.siteUrl)
  if (!call) throw new Error('no_keys')

  const secret = await getTenantSecret(tenantId, 'woocommerce_webhook_secret')
  if (!secret) throw new Error('no_webhook_secret')
  const hooks = await ensureWooWebhooks(call, wooDeliveryUrl(row.id), secret)
  if (!hooks.ok) throw new Error(`webhooks: ${hooks.error}`)

  const forCheck: WooListingForCheck[] = (await wantedListings(admin, row.id)).map((w) => ({
    listingId: w.listingId,
    sku: w.sku,
    productId: w.remoteProductId!,
    pushedQuantity: w.pushedQuantity,
    wantQuantity: w.wantQuantity,
    price: w.price,
  }))
  const products = await wooProductsById(call, forCheck.map((l) => l.productId))
  if (!products.ok) throw new Error(`products: ${products.error}`)

  const drift: Drift[] = compareWooListings(forCheck, products.data)
  const fixed = await queueFixes(admin, tenantId, row.id, fixesFor(drift))
  await writeReport(admin, row.id, {
    checked: forCheck.length,
    drift_count: drift.length,
    queued: fixed,
    webhooks_created: hooks.data.created,
    webhooks_reactivated: hooks.data.reactivated,
    webhooks_failed: hooks.data.failed.map((f) => f.topic),
    drift: drift.slice(0, REPORT_DRIFT_MAX),
  })
  return { checked: forCheck.length, drift: drift.length, fixed }
}

export async function reconcileWooChannels(deadlineMs: number): Promise<WooReconcileSummary> {
  const sum: WooReconcileSummary = { channels: 0, checked: 0, drift: 0, fixed: 0, failed: 0 }
  const { data, error } = await createAdminClient()
    .from('sales_channels')
    .select('tenant_id')
    .eq('kind', 'woocommerce')
    .neq('status', 'disconnected')
  if (error) throw new Error(`sales_channels read: ${error.message}`)
  for (const c of data ?? []) {
    if (Date.now() > deadlineMs) {
      sum.failed++
      continue
    }
    sum.channels++
    try {
      const r = await checkChannel(c.tenant_id)
      sum.checked += r.checked
      sum.drift += r.drift
      sum.fixed += r.fixed
    } catch (e) {
      sum.failed++
      console.error('[woo.reconcile]', c.tenant_id, e instanceof Error ? e.message : e)
    }
  }
  return sum
}
