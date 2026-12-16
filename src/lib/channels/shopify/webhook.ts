/**
 * Shopify webhooks in (rule 73, patches/0276) — pure, tested.
 *
 * shopify.dev (…/webhooks/subscribe/https, …/webhooks/delivery-structure):
 * - `X-Shopify-Hmac-Sha256` = base64 HMAC-SHA256 of the RAW body with the
 *   app's client secret (read the body as text BEFORE parsing it);
 * - `X-Shopify-Topic` (orders/create…), `X-Shopify-Shop-Domain` (the
 *   myshopify host), `X-Shopify-Webhook-Id` = one per delivery, the same on
 *   every retry → the dedupe key (never X-Shopify-Event-Id, shared by several
 *   subscriptions);
 * - answer 200 within 5 s; a non-200 is retried 8 times over 4 hours, and
 *   after 8 failures in a row an API-made subscription is DELETED (the
 *   nightly check makes it again).
 *
 * Shopify ids are 64-bit numbers: JSON.parse would round them. Orders and
 * lines carry `admin_graphql_api_id` (a string GID) — used instead; a
 * products/delete or refunds/create body has only the number, so it is
 * read from the RAW text (`rawIdOf`).
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import type { ChannelOrderInput, ChannelOrderLine, ParsedWebhook, WebhookInput } from '../types'

export function webhookSignature(rawBody: string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64')
}

export function verifyShopifyWebhook(input: WebhookInput, secret: string): boolean {
  if (!secret) return false
  const got = input.headers['x-shopify-hmac-sha256'] ?? ''
  if (!got) return false
  const a = Buffer.from(got, 'utf8')
  const b = Buffer.from(webhookSignature(input.rawBody, secret), 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

export const ORDER_TOPICS: ReadonlySet<string> = new Set(['orders/create', 'orders/paid'])
export const PRIVACY_TOPICS: ReadonlySet<string> = new Set(['customers/data_request', 'customers/redact', 'shop/redact'])

/** What Sol does with one delivery (after the signature was checked). */
export type ShopifyDelivery =
  | { kind: 'order' }
  | { kind: 'effect'; effect: 'order_cancelled' | 'order_refunded' | 'product_deleted'; ref: string | null }
  | { kind: 'uninstalled' }
  | { kind: 'privacy' }
  | { kind: 'other' }

/** A top-level `"key": 123…` number, exactly as sent (no JSON rounding). */
export function rawIdOf(rawBody: string, key: 'id' | 'order_id'): string | null {
  // The FIRST occurrence at any depth is not good enough in general, but the
  // two bodies this reads (products/delete: {"id":…}; refunds/create: its
  // "order_id" is top-level and unique in the body) have it once.
  const m = new RegExp(`"${key}"\\s*:\\s*"?(\\d{1,20})"?`).exec(rawBody)
  return m ? m[1] : null
}

export function classifyDelivery(topic: string, rawBody: string): ShopifyDelivery {
  if (ORDER_TOPICS.has(topic)) return { kind: 'order' }
  if (topic === 'app/uninstalled') return { kind: 'uninstalled' }
  if (PRIVACY_TOPICS.has(topic)) return { kind: 'privacy' }
  if (topic === 'orders/cancelled') {
    let gid: string | null = null
    try {
      const j = JSON.parse(rawBody) as { admin_graphql_api_id?: unknown }
      gid = typeof j.admin_graphql_api_id === 'string' ? j.admin_graphql_api_id : null
    } catch {
      gid = null
    }
    const n = gid ? null : rawIdOf(rawBody, 'id')
    return { kind: 'effect', effect: 'order_cancelled', ref: gid ?? (n ? `gid://shopify/Order/${n}` : null) }
  }
  if (topic === 'refunds/create') {
    const n = rawIdOf(rawBody, 'order_id')
    return { kind: 'effect', effect: 'order_refunded', ref: n ? `gid://shopify/Order/${n}` : null }
  }
  if (topic === 'products/delete') {
    const n = rawIdOf(rawBody, 'id')
    return { kind: 'effect', effect: 'product_deleted', ref: n ? `gid://shopify/Product/${n}` : null }
  }
  return { kind: 'other' }
}

// ── Money: decimal strings → whole cents and back (never floats) ──────────

export function toCents(v: unknown): number | null {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''
  const m = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(s)
  if (!m) return null
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
}

export function centsText(c: number): string {
  const neg = c < 0
  const a = Math.abs(c)
  return `${neg ? '-' : ''}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`
}

type ShopifyMoneySet = { shop_money?: { amount?: unknown; currency_code?: unknown } } | null | undefined

type ShopifyLine = {
  admin_graphql_api_id?: unknown
  sku?: unknown
  title?: unknown
  name?: unknown
  quantity?: unknown
  price?: unknown
  discount_allocations?: Array<{ amount?: unknown }> | null
  tax_lines?: Array<{ price?: unknown }> | null
}

type ShopifyOrder = {
  admin_graphql_api_id?: unknown
  name?: unknown
  created_at?: unknown
  currency?: unknown
  financial_status?: unknown
  total_price?: unknown
  total_tax?: unknown
  total_discounts?: unknown
  total_line_items_price?: unknown
  total_shipping_price_set?: ShopifyMoneySet
  email?: unknown
  contact_email?: unknown
  phone?: unknown
  customer?: { first_name?: unknown; last_name?: unknown; email?: unknown; phone?: unknown } | null
  billing_address?: { name?: unknown; phone?: unknown } | null
  line_items?: ShopifyLine[] | null
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/**
 * An orders/create or orders/paid body → Sol's order shape, or why not.
 * Only a PAID order is booked: a pending / authorized one is ignored here
 * and booked when orders/paid comes (the same order twice is one sale).
 *
 * Amounts (the database checks they add up — totals_mismatch otherwise):
 * - a line = its price × quantity less its discount_allocations;
 * - items_total = total_line_items_price less every line allocation;
 * - discount = total_discounts less the line allocations (what is left at
 *   order level, usually 0 — Shopify allocates order discounts to lines);
 * - shipping = total_shipping_price_set.shop_money, tax = total_tax,
 *   total = total_price.
 */
export function orderFromBody(rawBody: string): { ok: true; order: ChannelOrderInput } | { ok: false; ignore: string } | { ok: false; error: string } {
  let o: ShopifyOrder
  try {
    o = JSON.parse(rawBody) as ShopifyOrder
  } catch {
    return { ok: false, error: 'not_json' }
  }
  if (!o || typeof o !== 'object') return { ok: false, error: 'not_json' }
  if (o.financial_status !== 'paid') return { ok: false, ignore: `not_paid:${String(o.financial_status ?? '')}`.slice(0, 60) }
  const id = str(o.admin_graphql_api_id)
  if (!id) return { ok: false, error: 'no_order_id' }

  const lines: ChannelOrderLine[] = []
  let allocated = 0
  for (const [i, l] of (o.line_items ?? []).entries()) {
    const price = toCents(l.price)
    const qty = typeof l.quantity === 'number' ? l.quantity : NaN
    if (price === null || !Number.isInteger(qty)) return { ok: false, error: `bad_line:${i}` }
    let disc = 0
    for (const a of l.discount_allocations ?? []) {
      const c = toCents(a?.amount)
      if (c === null) return { ok: false, error: `bad_line:${i}` }
      disc += c
    }
    let tax: number | null = null
    if (Array.isArray(l.tax_lines)) {
      tax = 0
      for (const t of l.tax_lines) {
        const c = toCents(t?.price)
        if (c === null) return { ok: false, error: `bad_line:${i}` }
        tax += c
      }
    }
    allocated += disc
    lines.push({
      remoteLineId: str(l.admin_graphql_api_id),
      sku: str(l.sku),
      title: str(l.title) ?? str(l.name) ?? '(no title)',
      quantity: qty,
      unitPrice: centsText(price),
      lineDiscount: centsText(disc),
      tax: tax === null ? null : centsText(tax),
    })
  }

  const lineItems = toCents(o.total_line_items_price)
  const discounts = toCents(o.total_discounts)
  const shipping = toCents(o.total_shipping_price_set?.shop_money?.amount ?? '0')
  const tax = toCents(o.total_tax ?? '0')
  const total = toCents(o.total_price)
  if (lineItems === null || discounts === null || shipping === null || tax === null || total === null) {
    return { ok: false, error: 'bad_amount' }
  }
  const itemsTotal = lineItems - allocated
  const orderDiscount = discounts - allocated
  if (itemsTotal < 0 || orderDiscount < 0) return { ok: false, error: 'bad_amount' }

  const first = str(o.customer?.first_name)
  const last = str(o.customer?.last_name)
  const name = [first, last].filter(Boolean).join(' ') || str(o.billing_address?.name)

  return {
    ok: true,
    order: {
      remoteOrderId: id,
      number: str(o.name),
      createdAt: str(o.created_at),
      currency: str(o.currency) ?? '',
      contact: {
        name: name || null,
        email: str(o.email) ?? str(o.contact_email) ?? str(o.customer?.email),
        phone: str(o.phone) ?? str(o.customer?.phone) ?? str(o.billing_address?.phone),
      },
      itemsTotal: centsText(itemsTotal),
      discount: centsText(orderDiscount),
      shipping: centsText(shipping),
      tax: centsText(tax),
      total: centsText(total),
      lines,
    },
  }
}

/** ChannelAdapter.parseWebhook for Shopify (called only after the signature was checked). */
export function parseShopifyWebhook(input: WebhookInput): ParsedWebhook {
  const topic = (input.headers['x-shopify-topic'] ?? '').trim()
  const eventId = (input.headers['x-shopify-webhook-id'] ?? '').trim() || null
  if (!ORDER_TOPICS.has(topic)) return { kind: 'ignore', eventId, topic }
  if (!eventId) return { kind: 'invalid', error: 'no_webhook_id' }
  const parsed = orderFromBody(input.rawBody)
  if (parsed.ok) return { kind: 'order', eventId, topic, order: parsed.order }
  if ('ignore' in parsed) return { kind: 'ignore', eventId, topic: `${topic}:${parsed.ignore}` }
  return { kind: 'invalid', error: parsed.error }
}
