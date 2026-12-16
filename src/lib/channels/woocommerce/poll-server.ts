import 'server-only'

/**
 * The WooCommerce order poll (cron /api/cron/channel-poll, every 5 minutes,
 * rule 66; patches/0283). Self-hosted sites lose webhooks — a security
 * plugin, a cheap host, or WooCommerce itself switching a webhook off after
 * failed deliveries — so the poll is what makes orders dependable; the
 * webhook only makes them faster.
 *
 * For every WooCommerce channel that is not disconnected: the orders
 * MODIFIED after `orders_polled_at` (less a 2-minute overlap for clocks):
 * - a PAID order (`wooOrderPaid`) Sol does not have yet → the same
 *   `ingestChannelOrder` → channel_order_ingest() a webhook uses (one sale,
 *   or Needs attention; an order also delivered by webhook is booked once);
 * - a cancelled / refunded order Sol booked → channel_event_apply() stamps
 *   it (shown on the order; nothing undone — staff run the return);
 * - anything else (pending, on-hold…) waits for its next change.
 * The watermark moves to the latest change only when every page was read
 * and every order handled; otherwise nothing moves (the next run reads the
 * same orders again — an order Sol has is skipped, so that is safe) and the
 * run answers 500 (System health shows it).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { ingestChannelOrder } from '../ingest-server'
import { wooCallFor } from './connect-server'
import { ordersModifiedSince } from './ops'
import { orderFromWoo, type WooOrder } from './webhook'

const OVERLAP_MS = 2 * 60_000

export type PollSummary = {
  channels: number
  read: number
  booked: number
  attention: number
  stamped: number
  failed: number
}

function modifiedOf(o: Record<string, unknown>): string | null {
  const s = typeof o.date_modified_gmt === 'string' ? o.date_modified_gmt : null
  if (!s) return null
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`
  return Number.isNaN(Date.parse(iso)) ? null : new Date(iso).toISOString()
}

async function pollChannel(
  c: {
    id: string
    tenant_id: string
    shop_domain: string | null
    orders_polled_at: string | null
    connected_at: string | null
  },
  sum: PollSummary,
): Promise<void> {
  const admin = createAdminClient()
  const call = await wooCallFor(c.tenant_id, c.shop_domain)
  if (!call) throw new Error('no_keys')
  const fromMs = Date.parse(c.orders_polled_at ?? c.connected_at ?? new Date(Date.now() - 3_600_000).toISOString()) - OVERLAP_MS
  const read = await ordersModifiedSince(call, new Date(fromMs).toISOString())
  if (!read.ok) throw new Error(`orders: ${read.error}`)
  const orders = read.data.orders
  sum.read += orders.length
  if (orders.length === 0) return

  const ids = orders.map((o) => String(o.id ?? '')).filter((x) => /^\d{1,20}$/.test(x))
  const known = new Map<
    string,
    {
      sale_id: string | null
      channel_cancelled_at: string | null
      channel_refunded_at: string | null
    }
  >()
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin
      .from('channel_orders')
      .select('remote_order_id, sale_id, channel_cancelled_at, channel_refunded_at')
      .eq('channel_id', c.id)
      .in('remote_order_id', ids.slice(i, i + 200))
    if (error) throw new Error(`channel_orders read: ${error.message}`)
    for (const k of data ?? []) known.set(k.remote_order_id, k)
  }

  for (const o of orders) {
    const id = String(o.id ?? '')
    const status = typeof o.status === 'string' ? o.status : ''
    const had = known.get(id)
    if (had) {
      const effect =
        status === 'cancelled' && !had.channel_cancelled_at ? 'order_cancelled' : status === 'refunded' && !had.channel_refunded_at ? 'order_refunded' : null
      if (effect) {
        const { error } = await admin.rpc('channel_event_apply', {
          p_tenant_id: c.tenant_id,
          p_channel_id: c.id,
          p_remote_event_id: `poll:${id}:${status}`,
          p_topic: `poll:order.${status}`,
          p_raw_body: JSON.stringify({
            id: o.id,
            status,
            date_modified_gmt: o.date_modified_gmt ?? null,
          }),
          p_effect: effect,
          p_ref: id,
        })
        if (error) throw new Error(`channel_event_apply: ${error.message}`)
        sum.stamped++
      }
    } else {
      const parsed = orderFromWoo(o as WooOrder)
      if (parsed.ok) {
        const r = await ingestChannelOrder({
          tenantId: c.tenant_id,
          channelId: c.id,
          eventId: `poll:${id}`,
          topic: 'poll:order',
          rawBody: JSON.stringify(o),
          order: parsed.order,
        })
        if (r.kind === 'recorded') {
          if (r.result.status === 'sale_created') sum.booked++
          else if (!r.result.duplicate) sum.attention++
        } else if (r.kind === 'invalid') {
          await noteUnreadable(c.id, id, r.error)
        }
      } else if (!('ignore' in parsed)) {
        // Paid, but its numbers could not be read: said on the channel (the settings page shows it).
        await noteUnreadable(c.id, id, parsed.error)
      }
    }
  }

  // Every order was handled (a failure above threw before this line). The
  // watermark moves only when EVERY page was read: orders come sorted by
  // creation date, so a partial read could skip an older order changed later.
  if (!read.data.complete) throw new Error(`too_many_changes:${orders.length}`)
  const latest = orders
    .map(modifiedOf)
    .filter((x): x is string => !!x)
    .sort()
    .at(-1)
  if (latest) {
    const { error } = await admin.from('sales_channels').update({ orders_polled_at: latest }).eq('id', c.id)
    if (error) throw new Error(`watermark: ${error.message}`)
  }
}

async function noteUnreadable(channelId: string, orderId: string, why: string): Promise<void> {
  console.warn('[woo.poll] order not taken', channelId, orderId, why)
  await createAdminClient()
    .from('sales_channels')
    .update({
      last_error: `order ${orderId}: ${why}`.slice(0, 500),
      last_error_at: new Date().toISOString(),
    })
    .eq('id', channelId)
}

export async function pollWooChannels(deadlineMs: number): Promise<PollSummary> {
  const sum: PollSummary = {
    channels: 0,
    read: 0,
    booked: 0,
    attention: 0,
    stamped: 0,
    failed: 0,
  }
  const { data, error } = await createAdminClient()
    .from('sales_channels')
    .select('id, tenant_id, shop_domain, orders_polled_at, connected_at')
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
      await pollChannel(c, sum)
    } catch (e) {
      sum.failed++
      console.error('[woo.poll]', c.tenant_id, e instanceof Error ? e.message : e)
    }
  }
  return sum
}
