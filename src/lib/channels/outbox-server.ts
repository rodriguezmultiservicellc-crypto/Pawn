import 'server-only'

/**
 * The channel outbox, server side (patches/0275). Two callers:
 * - the cron /api/cron/channel-outbox, every minute (rule 66), every shop;
 * - `kickChannelOutbox(tenantId)` right after a counter sale, so "gone"
 *   reaches the channels within seconds instead of at the next cron run.
 * Rows are queued by the database alone (the "left available" trigger,
 * channel_listings_publish / _remove); this file only sends them.
 * Service role: the cron secret, or after the counter sale's own check.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import type { Json } from '@/types/database'
import type { FeedItem } from '@/lib/store/feed'
import { runOutbox, type ClaimedWork, type OutboxDeps, type OutboxSummary } from './outbox'
import { channelProduct, productHash } from './product'
import { adapterFor } from './registry'
import { isChannelKind, type ChannelConnection, type OutboxKind } from './types'

type Admin = ReturnType<typeof createAdminClient>

const OUTBOX_KINDS: ReadonlySet<string> = new Set<OutboxKind>(['upsert_product', 'set_quantity', 'end_listing'])

async function claim(admin: Admin, limit: number, tenantId: string | null): Promise<ClaimedWork[]> {
  const { data, error } = await admin.rpc('channel_outbox_claim', {
    p_limit: limit,
    ...(tenantId ? { p_tenant_id: tenantId } : {}),
  })
  if (error) throw new Error(`channel_outbox_claim: ${error.message}`)
  const out: ClaimedWork[] = []
  for (const r of data ?? []) {
    if (!isChannelKind(r.o_channel_kind) || !OUTBOX_KINDS.has(r.o_kind)) continue
    out.push({
      id: r.o_id,
      tenantId: r.o_tenant_id,
      channelId: r.o_channel_id,
      channelKind: r.o_channel_kind,
      channelStatus: r.o_channel_status,
      listingId: r.o_listing_id,
      kind: r.o_kind as OutboxKind,
      attempts: r.o_attempts,
      itemId: r.o_item_id,
      enabled: r.o_enabled,
      listingStatus: r.o_listing_status,
      remote: {
        productId: r.o_remote_product_id ?? null,
        variantId: r.o_remote_variant_id ?? null,
        inventoryItemId: r.o_remote_inventory_item_id ?? null,
      },
      pushedHash: r.o_pushed_hash ?? null,
      quantity: r.o_quantity,
      pushedQuantity: r.o_pushed_quantity ?? null,
    })
  }
  return out
}

function serverDeps(admin: Admin): OutboxDeps {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3060').replace(/\/+$/, '')
  return {
    adapterFor,
    connection: async (channelId) => {
      const { data, error } = await admin
        .from('sales_channels')
        .select('id, tenant_id, kind, shop_domain, location_ref, publication_ref')
        .eq('id', channelId)
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!data || !isChannelKind(data.kind)) return null
      const conn: ChannelConnection = {
        id: data.id,
        tenantId: data.tenant_id,
        kind: data.kind,
        shopDomain: data.shop_domain,
        locationRef: data.location_ref,
        publicationRef: data.publication_ref,
      }
      return conn
    },
    product: async (itemId) => {
      // The public view only: what it does not show is never published.
      const { data: row, error } = await admin
        .from('public_catalog_items')
        .select('id, tenant_id, sku, description, category, brand, model, metal, karat, weight_grams, condition, list_price')
        .eq('id', itemId)
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!row?.id || !row.sku || !row.category || row.list_price == null || !row.tenant_id) return null
      const [{ data: tenant, error: tErr }, { data: photos, error: pErr }] = await Promise.all([
        admin.from('tenants').select('public_slug').eq('id', row.tenant_id).maybeSingle(),
        admin
          .from('public_catalog_photos')
          .select('id')
          .eq('item_id', itemId)
          .order('is_primary', { ascending: false })
          .order('position', { ascending: true }),
      ])
      if (tErr ?? pErr) throw new Error((tErr ?? pErr)!.message)
      if (!tenant?.public_slug) return null
      const item: FeedItem = {
        sku: row.sku,
        description: row.description ?? '',
        category: row.category,
        brand: row.brand,
        model: row.model,
        metal: row.metal,
        karat: row.karat,
        weight_grams: row.weight_grams == null ? null : Number(row.weight_grams),
        condition: row.condition,
        list_price: Number(row.list_price),
        photoIds: (photos ?? []).map((p) => p.id).filter((id): id is string => !!id),
      }
      return channelProduct(item, `${appUrl}/s/${tenant.public_slug}`)
    },
    hash: productHash,
    done: async (a) => {
      const { error } = await admin.rpc('channel_outbox_done', {
        p_id: a.id,
        p_result: a.result,
        p_error: a.error ?? '',
        p_retry_seconds: a.retrySeconds,
        p_give_up: a.giveUp,
        p_remote: (a.remote
          ? { product_id: a.remote.productId, variant_id: a.remote.variantId, inventory_item_id: a.remote.inventoryItemId }
          : {}) as Json,
        p_pushed_hash: a.pushedHash ?? '',
        p_pushed_quantity: a.pushedQuantity ?? -1,
      })
      if (error) throw new Error(error.message)
    },
    nowMs: () => Date.now(),
  }
}

/**
 * Send what is due. `tenantId` = one shop only (the kick); omitted = every
 * shop (the cron). Claims in batches until nothing is due or the deadline.
 */
export async function drainChannelOutbox(opts: { tenantId?: string; deadlineMs: number; batch?: number }): Promise<OutboxSummary> {
  const admin = createAdminClient()
  const deps = serverDeps(admin)
  const total: OutboxSummary = { claimed: 0, sent: 0, skipped: 0, waiting: 0, failed: 0 }
  while (Date.now() < opts.deadlineMs) {
    const rows = await claim(admin, opts.batch ?? 50, opts.tenantId ?? null)
    if (rows.length === 0) break
    const s = await runOutbox(rows, deps, { concurrency: 4, deadlineMs: opts.deadlineMs })
    for (const k of Object.keys(total) as Array<keyof OutboxSummary>) total[k] += s[k]
    // Nothing was actually sent (all waiting / skipped): the rest can wait for the cron.
    if (s.sent === 0 && s.failed === 0) break
  }
  return total
}

/**
 * Right after a counter sale (run with `after()`): send this shop's due rows
 * now — the "left available" trigger queued set_quantity in the sale's own
 * transaction. Cheap when the shop has no channel (one count). Never throws:
 * the cron sends whatever this did not.
 */
export async function kickChannelOutbox(tenantId: string): Promise<void> {
  try {
    const { count, error } = await createAdminClient()
      .from('sales_channels')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .neq('status', 'disconnected')
    if (error) throw new Error(error.message)
    if (!count) return
    await drainChannelOutbox({ tenantId, deadlineMs: Date.now() + 10_000, batch: 20 })
  } catch (err) {
    console.error('[channels.kick]', tenantId, err instanceof Error ? err.message : err)
  }
}
