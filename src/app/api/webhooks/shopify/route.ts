/**
 * Shopify webhooks (patches/0276, rule 73) — POST /api/webhooks/shopify.
 * Subscribed through the API at connect (orders/create, orders/paid,
 * orders/cancelled, refunds/create, products/delete, app/uninstalled); the
 * privacy topics (customers/data_request, customers/redact, shop/redact)
 * land here too when the app's configuration sends them.
 *
 * 1. The RAW body is read as text and its X-Shopify-Hmac-Sha256 checked
 *    with the app's client secret BEFORE anything else — 401 otherwise
 *    (Shopify's rule for privacy webhooks; nothing is recorded).
 * 2. The Sol shop is found from X-Shopify-Shop-Domain (a header Shopify
 *    signed the body for — never the body itself) among Shopify channels.
 * 3. Orders → ingestChannelWebhook → channel_order_ingest() (one sale or
 *    Needs attention; the same X-Shopify-Webhook-Id twice = one answer).
 *    Everything else → channel_event_apply() (stored raw, deduped, its one
 *    effect). app/uninstalled → the channel is disconnected after the answer.
 * 4. 200 quickly (Shopify waits 5 s); 500 on a failure so Shopify delivers again.
 */

import { NextRequest, NextResponse, after } from 'next/server'
import { createHash } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { ingestChannelWebhook } from '@/lib/channels/ingest-server'
import { isShopDomain, shopifyAppConfig } from '@/lib/channels/shopify/config'
import { ShopifyAdapter } from '@/lib/channels/shopify/adapter'
import { classifyDelivery, verifyShopifyWebhook } from '@/lib/channels/shopify/webhook'
import { disconnectShopify } from '@/lib/channels/shopify/connect-server'
import { expireAccessToken, serverFetch, shopifyAccessToken } from '@/lib/channels/shopify/tokens-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BODY = 1_000_000

export async function POST(req: NextRequest) {
  const cfg = shopifyAppConfig()
  if (!cfg) return new NextResponse('not set up', { status: 503 })

  const rawBody = await req.text()
  if (rawBody.length > MAX_BODY) return new NextResponse('too large', { status: 413 })
  const headers: Record<string, string> = {}
  req.headers.forEach((v, k) => {
    headers[k.toLowerCase()] = v
  })
  const input = { headers, rawBody }
  if (!verifyShopifyWebhook(input, cfg.clientSecret)) return new NextResponse('unauthorized', { status: 401 })

  const topic = (headers['x-shopify-topic'] ?? '').trim()
  const shop = (headers['x-shopify-shop-domain'] ?? '').trim().toLowerCase()
  if (!topic || !isShopDomain(shop)) return NextResponse.json({ ok: true, ignored: 'no_topic_or_shop' })
  const deliveryId = (headers['x-shopify-webhook-id'] ?? '').trim() || `body:${createHash('sha256').update(rawBody).digest('hex')}`

  const admin = createAdminClient()
  // The live connection of that store; else the latest one (an uninstall or
  // a privacy request after a disconnect still has somewhere to land).
  const { data: rows, error } = await admin
    .from('sales_channels')
    .select('id, tenant_id, status, updated_at')
    .eq('kind', 'shopify')
    .eq('shop_domain', shop)
    .order('updated_at', { ascending: false })
    .limit(5)
  if (error) {
    console.error('[shopify.webhook] channel read', error.message)
    return new NextResponse('error', { status: 500 })
  }
  const channel = (rows ?? []).find((r) => r.status !== 'disconnected') ?? (rows ?? [])[0]
  if (!channel) return NextResponse.json({ ok: true, ignored: 'unknown_shop' })

  const delivery = classifyDelivery(topic, rawBody)
  try {
    if (delivery.kind === 'order') {
      const adapter = new ShopifyAdapter({
        fetch: serverFetch,
        accessToken: (conn) => shopifyAccessToken(conn),
        onUnauthorized: (conn) => expireAccessToken(conn),
      })
      const outcome = await ingestChannelWebhook({
        tenantId: channel.tenant_id,
        channelId: channel.id,
        adapter,
        secret: cfg.clientSecret,
        input,
      })
      if (outcome.kind === 'invalid') console.warn('[shopify.webhook] order not taken', outcome.error)
      return NextResponse.json({ ok: true, outcome: outcome.kind })
    }

    const effect = delivery.kind === 'effect' ? delivery.effect : 'none'
    const ref = delivery.kind === 'effect' ? delivery.ref : null
    const { data, error: aErr } = await admin.rpc('channel_event_apply', {
      p_tenant_id: channel.tenant_id,
      p_channel_id: channel.id,
      p_remote_event_id: deliveryId.slice(0, 255),
      p_topic: topic.slice(0, 100),
      p_raw_body: rawBody,
      p_effect: effect,
      p_ref: ref ?? '',
    })
    if (aErr) throw new Error(aErr.message)
    const isNew = data?.[0]?.o_new === true

    if (isNew && delivery.kind === 'uninstalled' && channel.status !== 'disconnected') {
      // After the answer: billing may call Stripe (Shopify waits 5 s at most).
      after(async () => {
        try {
          await disconnectShopify({ tenantId: channel.tenant_id, userId: null, reason: 'app/uninstalled', uninstalled: true })
        } catch (e) {
          console.error('[shopify.webhook] uninstall', e instanceof Error ? e.message : e)
        }
      })
    }
    if (isNew && delivery.kind === 'privacy') {
      // The body is kept in channel_events; the audit row says only what came.
      await logAudit({
        tenantId: channel.tenant_id,
        userId: null,
        action: 'channel_privacy_request',
        tableName: 'channel_events',
        recordId: channel.id,
        changes: { kind: 'shopify', topic, delivery_id: deliveryId.slice(0, 120) },
      })
    }
    return NextResponse.json({ ok: true, recorded: isNew })
  } catch (err) {
    console.error('[shopify.webhook]', topic, err instanceof Error ? err.message : err)
    return new NextResponse('error', { status: 500 })
  }
}
