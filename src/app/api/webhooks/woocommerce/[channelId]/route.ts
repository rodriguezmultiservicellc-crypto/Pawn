/**
 * WooCommerce webhooks (patches/0283, rule 73) —
 * POST /api/webhooks/woocommerce/<channel id>.
 * Sol creates them on the site at connect (order.created, order.updated,
 * product.deleted), each pointing at THIS channel's address and signed with
 * the channel's own secret (Vault kind woocommerce_webhook_secret).
 *
 * 1. The channel comes from the address; the RAW body's
 *    X-WC-Webhook-Signature is checked with that channel's secret BEFORE
 *    anything else — 401 otherwise, nothing recorded. X-WC-Webhook-Source
 *    (the site, as the site says) is never trusted.
 * 2. WooCommerce's ping (`webhook_id=<n>`, sent when a webhook is saved or
 *    switched on) is answered 200 and nothing else.
 * 3. Orders → ingestChannelWebhook → channel_order_ingest() (one sale or
 *    Needs attention; the same delivery twice = one answer; the poll may
 *    have booked it already = one sale). A cancelled / refunded update and
 *    product.deleted → channel_event_apply() (stored, deduped, one effect).
 * 4. 200 quickly; 500 on a failure so WooCommerce delivers again (it turns a
 *    webhook off after repeated failures — the nightly check switches it on
 *    again, and the poll brings what it missed).
 */

import { NextRequest, NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { getTenantSecret } from '@/lib/secrets/vault'
import { ingestChannelWebhook } from '@/lib/channels/ingest-server'
import { WooCommerceAdapter } from '@/lib/channels/woocommerce/adapter'
import { wooCallFor } from '@/lib/channels/woocommerce/connect-server'
import { classifyWooDelivery, isWooPing, verifyWooWebhook } from '@/lib/channels/woocommerce/webhook'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BODY = 1_000_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(req: NextRequest, props: { params: Promise<{ channelId: string }> }) {
  const { channelId } = await props.params
  if (!UUID.test(channelId)) return new NextResponse('not found', { status: 404 })

  const rawBody = await req.text()
  if (rawBody.length > MAX_BODY) return new NextResponse('too large', { status: 413 })
  // The ping carries no order and is not signed like a delivery: nothing to do.
  if (isWooPing(rawBody)) return NextResponse.json({ ok: true, ping: true })

  const admin = createAdminClient()
  const { data: channel, error } = await admin
    .from('sales_channels')
    .select('id, tenant_id, kind, status, shop_domain')
    .eq('id', channelId)
    .eq('kind', 'woocommerce')
    .maybeSingle()
  if (error) {
    console.error('[woo.webhook] channel read', error.message)
    return new NextResponse('error', { status: 500 })
  }
  if (!channel) return new NextResponse('not found', { status: 404 })
  const secret = await getTenantSecret(channel.tenant_id, 'woocommerce_webhook_secret')
  // Disconnected (secret cleared): refused like any unsigned delivery.
  if (!secret) return new NextResponse('unauthorized', { status: 401 })

  const headers: Record<string, string> = {}
  req.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v
  })
  const input = { headers, rawBody }
  if (!verifyWooWebhook(input, secret)) return new NextResponse('unauthorized', { status: 401 })

  const topic = (headers['x-wc-webhook-topic'] ?? '').trim()
  if (!topic) return NextResponse.json({ ok: true, ignored: 'no_topic' })
  const deliveryId =
    (headers['x-wc-webhook-delivery-id'] ?? '').trim() || `body:${createHash('sha256').update(rawBody).digest('hex')}`

  let body: unknown = null
  try {
    body = JSON.parse(rawBody)
  } catch {
    body = null
  }
  const delivery = classifyWooDelivery(topic, body)
  try {
    if (delivery.kind === 'order') {
      const adapter = new WooCommerceAdapter({ call: (conn) => wooCallFor(conn.tenantId, conn.shopDomain) })
      const outcome = await ingestChannelWebhook({ tenantId: channel.tenant_id, channelId: channel.id, adapter, secret, input })
      if (outcome.kind === 'invalid') console.warn('[woo.webhook] order not taken', outcome.error)
      return NextResponse.json({ ok: true, outcome: outcome.kind })
    }
    const effect = delivery.kind === 'effect' ? delivery.effect : 'none'
    const ref = delivery.kind === 'effect' ? delivery.ref : null
    const { data, error: aErr } = await admin.rpc('channel_event_apply', {
      p_tenant_id: channel.tenant_id,
      p_channel_id: channel.id,
      p_remote_event_id: `wh:${deliveryId}`.slice(0, 255),
      p_topic: topic.slice(0, 100),
      p_raw_body: rawBody,
      p_effect: effect,
      p_ref: ref ?? '',
    })
    if (aErr) throw new Error(aErr.message)
    return NextResponse.json({ ok: true, recorded: data?.[0]?.o_new === true })
  } catch (err) {
    console.error('[woo.webhook]', topic, err instanceof Error ? err.message : err)
    return new NextResponse('error', { status: 500 })
  }
}
