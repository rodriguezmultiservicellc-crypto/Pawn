import 'server-only'

/**
 * The nightly Shopify check (cron /api/cron/channel-reconcile, rule 66;
 * patches/0276). For every Shopify channel that is not disconnected:
 *
 * 1. the webhooks — made again when missing (Shopify deletes an API-made
 *    subscription after 8 failed deliveries in a row);
 * 2. every live listing, Sol vs Shopify (`compareListings`): product gone,
 *    not active, not on the Online Store, another SKU, another price,
 *    another count;
 * 3. Sol is the master: a count ABOVE Sol's → a quantity push; a price /
 *    SKU / status / publication that differs → an upsert (its hash is
 *    cleared so it is really sent). A count BELOW Sol's is only reported (an
 *    order may be on its way). A product gone is reported (products/delete
 *    normally ends the listing).
 * 4. the report goes on sales_channels.reconcile_report (the Shopify
 *    settings page shows it).
 *
 * A read that fails skips that channel and the run answers 500 (System
 * health shows the job failing) — never "no drift" (rule 53).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { queueFixes, wantedListings, writeReport } from '../reconcile-server'
import { shopifyAppConfig } from './config'
import { gqlFor, loadShopifyChannel, webhookUri } from './connect-server'
import { compareListings, ensureWebhooks, fixesFor, NODES_CHECK, type CheckNode, type Drift, type ListingForCheck } from './ops'

const NODES_BATCH = 50
const REPORT_DRIFT_MAX = 100

export type ReconcileSummary = { channels: number; checked: number; drift: number; fixed: number; failed: number }

async function checkChannel(tenantId: string, deadlineMs: number): Promise<{ checked: number; drift: number; fixed: number }> {
  const admin = createAdminClient()
  const cfg = shopifyAppConfig()
  const row = await loadShopifyChannel(tenantId, admin)
  if (!cfg || !row || row.status === 'disconnected' || !row.hasToken || !row.locationRef) return { checked: 0, drift: 0, fixed: 0 }
  const gql = gqlFor(row)

  const hooks = await ensureWebhooks(gql, webhookUri(cfg))
  if (!hooks.ok) throw new Error(`webhooks: ${hooks.error}`)

  // Live listings + what Sol wants for each (shared with WooCommerce).
  const forCheck: ListingForCheck[] = (await wantedListings(admin, row.id))
    .filter((w) => w.remoteVariantId)
    .map((w) => ({
      listingId: w.listingId,
      sku: w.sku,
      variantId: w.remoteVariantId!,
      pushedQuantity: w.pushedQuantity,
      wantQuantity: w.wantQuantity,
      price: w.price,
    }))

  const nodes = new Map<string, CheckNode>()
  for (let i = 0; i < forCheck.length; i += NODES_BATCH) {
    if (Date.now() > deadlineMs) throw new Error('out_of_time')
    const batch = forCheck.slice(i, i + NODES_BATCH)
    const r = await gql<{ nodes: CheckNode[] }>(NODES_CHECK, {
      ids: batch.map((b) => b.variantId),
      loc: row.locationRef,
      pub: row.publicationRef ?? 'gid://shopify/Publication/0',
      hasPub: !!row.publicationRef,
    })
    if (!r.ok) throw new Error(`nodes: ${r.error}`)
    for (const n of r.data.nodes) if (n?.id) nodes.set(n.id, n)
  }

  const drift: Drift[] = compareListings(forCheck, nodes, !!row.publicationRef)
  const fixed = await queueFixes(admin, tenantId, row.id, fixesFor(drift))

  const report = {
    checked: forCheck.length,
    drift_count: drift.length,
    queued: fixed,
    webhooks_created: hooks.data.created,
    webhooks_failed: hooks.data.failed.map((f) => f.topic),
    drift: drift.slice(0, REPORT_DRIFT_MAX),
  }
  await writeReport(admin, row.id, report)
  return { checked: forCheck.length, drift: drift.length, fixed }
}

export async function reconcileShopifyChannels(deadlineMs: number): Promise<ReconcileSummary> {
  const sum: ReconcileSummary = { channels: 0, checked: 0, drift: 0, fixed: 0, failed: 0 }
  if (!shopifyAppConfig()) return sum
  const { data, error } = await createAdminClient()
    .from('sales_channels')
    .select('tenant_id')
    .eq('kind', 'shopify')
    .neq('status', 'disconnected')
  if (error) throw new Error(`sales_channels read: ${error.message}`)
  for (const c of data ?? []) {
    if (Date.now() > deadlineMs) {
      sum.failed++
      continue
    }
    sum.channels++
    try {
      const r = await checkChannel(c.tenant_id, deadlineMs)
      sum.checked += r.checked
      sum.drift += r.drift
      sum.fixed += r.fixed
    } catch (e) {
      sum.failed++
      console.error('[shopify.reconcile]', c.tenant_id, e instanceof Error ? e.message : e)
    }
  }
  return sum
}
