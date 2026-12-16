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
import { ingestWebhook, type IngestOutcome } from './ingest'
import type { ChannelAdapter, WebhookInput } from './types'

export async function ingestChannelWebhook(args: {
  tenantId: string
  channelId: string
  adapter: ChannelAdapter
  secret: string
  input: WebhookInput
}): Promise<IngestOutcome> {
  const admin = createAdminClient()
  const outcome = await ingestWebhook(args.input, {
    adapter: args.adapter,
    secret: args.secret,
    rpc: async ({ eventId, topic, rawBody, order }) => {
      const { data, error } = await admin.rpc('channel_order_ingest', {
        p_tenant_id: args.tenantId,
        p_channel_id: args.channelId,
        p_remote_event_id: eventId,
        p_topic: topic,
        p_raw_body: rawBody,
        p_order: order as unknown as Json,
      })
      // A failure throws: the route answers 500 and the channel delivers again.
      if (error) throw new Error(`channel_order_ingest: ${error.message}`)
      const r = data?.[0]
      return {
        orderId: r?.o_order_id ?? null,
        status: r?.o_status ?? null,
        saleId: r?.o_sale_id ?? null,
        reason: r?.o_reason ?? null,
        duplicate: r?.o_duplicate === true,
      }
    },
  })
  if (outcome.kind === 'recorded' && !outcome.result.duplicate) {
    await logAudit({
      tenantId: args.tenantId,
      userId: null,
      action: outcome.result.status === 'sale_created' ? 'channel_order_booked' : 'channel_order_needs_attention',
      tableName: 'channel_orders',
      recordId: outcome.result.orderId ?? args.channelId,
      changes: { channel_id: args.channelId, sale_id: outcome.result.saleId, reason: outcome.result.reason },
    })
  }
  return outcome
}
