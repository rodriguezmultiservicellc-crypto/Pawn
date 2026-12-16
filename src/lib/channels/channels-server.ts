import 'server-only'

/**
 * Reads and staff writes of the sales channels (patches/0275). The six tables
 * have RLS on with NO policy: every function here uses the service role and
 * is called only AFTER the caller's check — 'integrations.channels' to
 * publish / remove, 'pos.sell' for the channel orders queue (the online
 * orders permission), Settings for the cards. A failed read throws (rule 53).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import {
  CHANNEL_KINDS,
  isChannelKind,
  type ChannelKind,
  type ChannelStatus,
  type ChannelSummary,
  type ListingStatus,
} from './types'

/** One card per kind, connected or not (a kind with no row = not connected). */
export async function loadChannelSummaries(tenantId: string): Promise<ChannelSummary[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('sales_channels')
    .select('id, kind, status, shop_domain, last_ok_at, last_error, last_error_at')
    .eq('tenant_id', tenantId)
  if (error) throw new Error(`sales_channels read: ${error.message}`)
  const rows = data ?? []
  const live = new Map<string, number>()
  await Promise.all(
    rows.map(async (r) => {
      const { count, error: cErr } = await admin
        .from('channel_listings')
        .select('id', { count: 'exact', head: true })
        .eq('channel_id', r.id)
        .eq('status', 'live')
        .eq('enabled', true)
      if (cErr) throw new Error(`channel_listings count: ${cErr.message}`)
      live.set(r.id, count ?? 0)
    }),
  )
  return CHANNEL_KINDS.map((kind) => {
    const r = rows.find((x) => x.kind === kind)
    return {
      id: r?.id ?? null,
      kind,
      status: (r?.status ?? 'disconnected') as ChannelStatus,
      shopDomain: r?.shop_domain ?? null,
      lastOkAt: r?.last_ok_at ?? null,
      lastError: r?.last_error ?? null,
      lastErrorAt: r?.last_error_at ?? null,
      liveListings: r ? (live.get(r.id) ?? 0) : 0,
    }
  })
}

export type ItemListing = {
  channelId: string
  kind: ChannelKind
  channelStatus: ChannelStatus
  enabled: boolean
  status: ListingStatus
  lastPushedAt: string | null
  pushedQuantity: number | null
  lastError: string | null
  lastErrorAt: string | null
}

/** A piece's listings on every channel of the shop (the item page). */
export async function loadItemListings(tenantId: string, itemId: string): Promise<ItemListing[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('channel_listings')
    .select('channel_id, enabled, status, last_pushed_at, pushed_quantity, last_error, last_error_at, sales_channels!inner(kind, status)')
    .eq('tenant_id', tenantId)
    .eq('inventory_item_id', itemId)
  if (error) throw new Error(`channel_listings read: ${error.message}`)
  const out: ItemListing[] = []
  for (const r of data ?? []) {
    const ch = r.sales_channels as unknown as { kind: string; status: string } | null
    if (!ch || !isChannelKind(ch.kind)) continue
    out.push({
      channelId: r.channel_id,
      kind: ch.kind,
      channelStatus: ch.status as ChannelStatus,
      enabled: r.enabled,
      status: r.status as ListingStatus,
      lastPushedAt: r.last_pushed_at,
      pushedQuantity: r.pushed_quantity,
      lastError: r.last_error,
      lastErrorAt: r.last_error_at,
    })
  }
  return out
}

export type PublishResult = { published: number; already: number; skipped: number }

export async function publishPieces(args: {
  tenantId: string
  channelId: string
  itemIds: string[]
  userId: string
}): Promise<PublishResult> {
  const { data, error } = await createAdminClient().rpc('channel_listings_publish', {
    p_tenant_id: args.tenantId,
    p_channel_id: args.channelId,
    p_item_ids: args.itemIds,
    p_user_id: args.userId,
  })
  if (error) throw new Error(error.message)
  const r = data?.[0]
  return { published: r?.o_published ?? 0, already: r?.o_already ?? 0, skipped: r?.o_skipped ?? 0 }
}

export async function removePieces(args: {
  tenantId: string
  channelId: string
  itemIds: string[]
  userId: string
}): Promise<number> {
  const { data, error } = await createAdminClient().rpc('channel_listings_remove', {
    p_tenant_id: args.tenantId,
    p_channel_id: args.channelId,
    p_item_ids: args.itemIds,
    p_user_id: args.userId,
  })
  if (error) throw new Error(error.message)
  return typeof data === 'number' ? data : 0
}

// ── Channel orders (Online orders) ─────────────────────────────────────────

export type ChannelOrderRow = {
  id: string
  kind: ChannelKind
  number: string
  customer: string | null
  total: number
  status: string
  reason: string | null
  /** The database's list of what is wrong (per line). */
  detail: Array<Record<string, unknown>>
  saleId: string | null
  saleNumber: string | null
  receivedAt: string
  resolvedNote: string | null
  /** Shopify said cancelled / refunded after the sale (patches/0276) — staff run the Sol return. */
  channelCancelledAt: string | null
  channelRefundedAt: string | null
}

export type ChannelOrdersTab = 'channel' | 'attention'

/** The latest 200 channel orders — or the ones waiting for staff (Needs attention). */
export async function loadChannelOrders(tenantId: string, tab: ChannelOrdersTab): Promise<ChannelOrderRow[]> {
  const admin = createAdminClient()
  let q = admin
    .from('channel_orders')
    .select(
      'id, remote_order_id, remote_order_number, contact_name, contact_email, total, status, attention_reason, attention_detail, sale_id, created_at, resolved_note, channel_cancelled_at, channel_refunded_at, sales_channels!inner(kind), sales(sale_number)',
    )
    .eq('tenant_id', tenantId)
    .order('created_at', { ascending: false })
    .limit(200)
  if (tab === 'attention') q = q.eq('status', 'needs_attention')
  const { data, error } = await q
  if (error) throw new Error(`channel_orders read: ${error.message}`)
  const out: ChannelOrderRow[] = []
  for (const r of data ?? []) {
    const ch = r.sales_channels as unknown as { kind: string } | null
    if (!ch || !isChannelKind(ch.kind)) continue
    const sale = r.sales as unknown as { sale_number: string | null } | null
    out.push({
      id: r.id,
      kind: ch.kind,
      number: r.remote_order_number ?? r.remote_order_id,
      customer: r.contact_name ?? r.contact_email,
      total: Number(r.total),
      status: r.status,
      reason: r.attention_reason,
      detail: Array.isArray(r.attention_detail) ? (r.attention_detail as Array<Record<string, unknown>>) : [],
      saleId: r.sale_id,
      saleNumber: sale?.sale_number ?? null,
      receivedAt: r.created_at,
      resolvedNote: r.resolved_note,
      channelCancelledAt: r.channel_cancelled_at,
      channelRefundedAt: r.channel_refunded_at,
    })
  }
  return out
}

/** How many orders wait for staff (the tab's count; the bell later). */
export async function countNeedsAttention(tenantId: string): Promise<number> {
  const { count, error } = await createAdminClient()
    .from('channel_orders')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('status', 'needs_attention')
  if (error) throw new Error(`channel_orders count: ${error.message}`)
  return count ?? 0
}
