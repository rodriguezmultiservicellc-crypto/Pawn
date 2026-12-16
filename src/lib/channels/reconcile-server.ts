import 'server-only'

/**
 * The parts of the nightly channel check every channel shares (rule 73;
 * Shopify patches/0276, WooCommerce patches/0283): what Sol wants for each
 * live listing, and sending the fixes. Each channel's own file reads ITS
 * side and compares (shopify/reconcile-server.ts, woocommerce/reconcile-server.ts).
 * Any failed read throws — never "no drift" (rule 53).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import type { Json } from '@/types/database'

type Admin = ReturnType<typeof createAdminClient>

const PAGE = 1000

export type WantedListing = {
  listingId: string
  itemId: string
  remoteProductId: string | null
  remoteVariantId: string | null
  /** What Sol last sent. */
  pushedQuantity: number | null
  sku: string
  /** Sol's list price, two decimals. */
  price: string
  /** 1 while the public view shows the piece (the channel may sell it), else 0. */
  wantQuantity: number
}

/** Every live listing of the channel that the channel holds, with what Sol wants for it (paged). */
export async function wantedListings(admin: Admin, channelId: string): Promise<WantedListing[]> {
  const listings: Array<{ id: string; item: string; product: string | null; variant: string | null; pushed: number | null }> = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from('channel_listings')
      .select('id, inventory_item_id, remote_product_id, remote_variant_id, pushed_quantity')
      .eq('channel_id', channelId)
      .eq('status', 'live')
      .not('remote_product_id', 'is', null)
      .order('id')
      .range(from, from + PAGE - 1)
    if (error) throw new Error(`channel_listings read: ${error.message}`)
    for (const l of data ?? []) {
      listings.push({ id: l.id, item: l.inventory_item_id, product: l.remote_product_id, variant: l.remote_variant_id, pushed: l.pushed_quantity })
    }
    if ((data ?? []).length < PAGE) break
  }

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

  return listings.map((l) => {
    const it = items.get(l.item)
    return {
      listingId: l.id,
      itemId: l.item,
      remoteProductId: l.product,
      remoteVariantId: l.variant,
      pushedQuantity: l.pushed,
      sku: it?.sku ?? '',
      price: it?.price ?? '0.00',
      wantQuantity: it?.listed ? 1 : 0,
    }
  })
}

/**
 * Sol is the master: an upsert for every listing whose text / price / SKU /
 * status drifted (its hash cleared so it is really sent), a quantity push
 * where the channel shows MORE than Sol. Answers how many were queued.
 */
export async function queueFixes(
  admin: Admin,
  tenantId: string,
  channelId: string,
  fixes: { upsert: readonly string[]; setQuantity: readonly string[] },
): Promise<number> {
  if (fixes.upsert.length > 0) {
    for (let i = 0; i < fixes.upsert.length; i += 500) {
      const { error } = await admin.from('channel_listings').update({ pushed_hash: null }).in('id', fixes.upsert.slice(i, i + 500))
      if (error) throw new Error(`hash clear: ${error.message}`)
    }
  }
  let queued = 0
  for (const [kind, ids] of [['upsert_product', fixes.upsert], ['set_quantity', fixes.setQuantity]] as const) {
    for (let i = 0; i < ids.length; i += 500) {
      const { data, error } = await admin.rpc('channel_outbox_queue', {
        p_tenant_id: tenantId,
        p_channel_id: channelId,
        p_listing_ids: ids.slice(i, i + 500),
        p_kind: kind,
      })
      if (error) throw new Error(`queue: ${error.message}`)
      queued += typeof data === 'number' ? data : 0
    }
  }
  return queued
}

/** The check's report on the channel row (its settings page shows it). */
export async function writeReport(admin: Admin, channelId: string, report: Record<string, unknown>): Promise<void> {
  const { error } = await admin
    .from('sales_channels')
    .update({ reconciled_at: new Date().toISOString(), reconcile_report: report as unknown as Json })
    .eq('id', channelId)
  if (error) throw new Error(`report write: ${error.message}`)
}
