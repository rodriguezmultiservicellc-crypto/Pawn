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
import type { Json } from '@/types/database'
import { shopifyAppConfig } from './config'
import { gqlFor, loadShopifyChannel, webhookUri } from './connect-server'
import { compareListings, ensureWebhooks, fixesFor, NODES_CHECK, type CheckNode, type Drift, type ListingForCheck } from './ops'

const PAGE = 1000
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

  // Live listings (paged past the API's 1,000-row default).
  const listings: Array<{ id: string; item: string; variant: string; pushed: number | null }> = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from('channel_listings')
      .select('id, inventory_item_id, remote_variant_id, pushed_quantity')
      .eq('channel_id', row.id)
      .eq('status', 'live')
      .not('remote_variant_id', 'is', null)
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw new Error(`channel_listings read: ${error.message}`)
    for (const l of data ?? []) listings.push({ id: l.id, item: l.inventory_item_id, variant: l.remote_variant_id!, pushed: l.pushed_quantity })
    if ((data ?? []).length < PAGE) break
  }

  // What Sol wants: the piece in the public view (1) or not (0), its SKU and price.
  const items = new Map<string, { sku: string; price: string; listed: boolean }>()
  for (let i = 0; i < listings.length; i += 200) {
    const ids = listings.slice(i, i + 200).map((l) => l.item)
    const [inv, pub] = await Promise.all([
      admin.from('inventory_items').select('id, sku, list_price').in('id', ids),
      admin.from('public_catalog_items').select('id').in('id', ids),
    ])
    if (inv.error ?? pub.error) throw new Error(`items read: ${(inv.error ?? pub.error)!.message}`)
    const listed = new Set((pub.data ?? []).map((p) => p.id))
    for (const it of inv.data ?? []) {
      items.set(it.id, { sku: it.sku ?? '', price: Number(it.list_price ?? 0).toFixed(2), listed: listed.has(it.id) })
    }
  }

  const forCheck: ListingForCheck[] = listings.map((l) => {
    const it = items.get(l.item)
    return {
      listingId: l.id,
      sku: it?.sku ?? '',
      variantId: l.variant,
      pushedQuantity: l.pushed,
      wantQuantity: it?.listed ? 1 : 0,
      price: it?.price ?? '0.00',
    }
  })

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
  const fixes = fixesFor(drift)
  let fixed = 0
  if (fixes.upsert.length > 0) {
    // Cleared so the outbox really sends it (an unchanged hash is skipped).
    const { error } = await admin.from('channel_listings').update({ pushed_hash: null }).in('id', fixes.upsert)
    if (error) throw new Error(`hash clear: ${error.message}`)
  }
  for (const [kind, ids] of [['upsert_product', fixes.upsert], ['set_quantity', fixes.setQuantity]] as const) {
    for (let i = 0; i < ids.length; i += 500) {
      const { data, error } = await admin.rpc('channel_outbox_queue', {
        p_tenant_id: tenantId,
        p_channel_id: row.id,
        p_listing_ids: ids.slice(i, i + 500),
        p_kind: kind,
      })
      if (error) throw new Error(`queue: ${error.message}`)
      fixed += typeof data === 'number' ? data : 0
    }
  }

  const report = {
    checked: forCheck.length,
    drift_count: drift.length,
    queued: fixed,
    webhooks_created: hooks.data.created,
    webhooks_failed: hooks.data.failed.map((f) => f.topic),
    drift: drift.slice(0, REPORT_DRIFT_MAX),
  }
  const { error } = await admin
    .from('sales_channels')
    .update({ reconciled_at: new Date().toISOString(), reconcile_report: report as unknown as Json })
    .eq('id', row.id)
  if (error) throw new Error(`report write: ${error.message}`)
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
