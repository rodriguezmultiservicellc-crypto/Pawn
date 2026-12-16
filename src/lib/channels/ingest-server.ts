import 'server-only'

/**
 * An order webhook into Sol (patches/0275) — what C2's /api/webhooks/shopify
 * (and C3's WooCommerce route) call once they know which channel the delivery
 * is for. The channel is NEVER taken from the body: the route finds it from
 * the shop domain on the verified delivery, and the secret from the Vault.
 * The sale itself is booked by channel_order_ingest() alone.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import type { Json } from '@/types/database'
import { ingestWebhook, orderPayload, type IngestOutcome, type IngestRpcResult, type OrderPayload } from './ingest'
import type { ChannelAdapter, ChannelOrderInput, WebhookInput } from './types'

type IngestArgs = { eventId: string; topic: string; rawBody: string; order: OrderPayload }

/** channel_order_ingest() for one checked order — the ONE server call (webhook and poll). */
async function ingestRpc(tenantId: string, channelId: string, a: IngestArgs): Promise<IngestRpcResult> {
  const { data, error } = await createAdminClient().rpc('channel_order_ingest', {
    p_tenant_id: tenantId,
    p_channel_id: channelId,
    p_remote_event_id: a.eventId,
    p_topic: a.topic,
    p_raw_body: a.rawBody,
    p_order: a.order as unknown as Json,
  })
  // A failure throws: the route answers 500 (the channel delivers again) / the poll keeps its watermark.
  if (error) throw new Error(`channel_order_ingest: ${error.message}`)
  const r = data?.[0]
  return {
    orderId: r?.o_order_id ?? null,
    status: r?.o_status ?? null,
    saleId: r?.o_sale_id ?? null,
    reason: r?.o_reason ?? null,
    duplicate: r?.o_duplicate === true,
  }
}

async function auditOutcome(tenantId: string, channelId: string, result: IngestRpcResult): Promise<void> {
  if (result.duplicate) return
  await logAudit({
    tenantId,
    userId: null,
    action: result.status === 'sale_created' ? 'channel_order_booked' : 'channel_order_needs_attention',
    tableName: 'channel_orders',
    recordId: result.orderId ?? channelId,
    changes: { channel_id: channelId, sale_id: result.saleId, reason: result.reason },
  })
}

export async function ingestChannelWebhook(args: {
  tenantId: string
  channelId: string
  adapter: ChannelAdapter
  secret: string
  input: WebhookInput
}): Promise<IngestOutcome> {
  const outcome = await ingestWebhook(args.input, {
    adapter: args.adapter,
    secret: args.secret,
    rpc: (a) => ingestRpc(args.tenantId, args.channelId, a),
  })
  if (outcome.kind === 'recorded') await auditOutcome(args.tenantId, args.channelId, outcome.result)
  return outcome
}

/**
 * An order Sol READ from the channel itself (WooCommerce's poll, patches/0283)
 * — no signature to check: Sol asked the site with its own keys. The same
 * shape check and the same database function as a webhook, so an order that
 * also came by webhook is booked once (channel_orders is UNIQUE per channel +
 * remote order id).
 */
export async function ingestChannelOrder(args: {
  tenantId: string
  channelId: string
  eventId: string
  topic: string
  rawBody: string
  order: ChannelOrderInput
}): Promise<IngestOutcome> {
  const payload = orderPayload(args.order)
  if (!payload.ok) return { kind: 'invalid', error: payload.error }
  const result = await ingestRpc(args.tenantId, args.channelId, {
    eventId: args.eventId,
    topic: args.topic,
    rawBody: args.rawBody,
    order: payload.payload,
  })
  await auditOutcome(args.tenantId, args.channelId, result)
  return { kind: 'recorded', result }
}
