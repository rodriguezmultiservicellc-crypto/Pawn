/**
 * WooCommerce orders and webhooks in (rule 73, patches/0283) — pure, tested.
 *
 * A delivery (WooCommerce's WC_Webhook):
 * - `X-WC-Webhook-Signature` = base64 HMAC-SHA256 of the RAW body with the
 *   webhook's secret — Sol makes that secret per channel (Vault kind
 *   woocommerce_webhook_secret) and sets it when it creates the webhook;
 * - `X-WC-Webhook-Topic` (order.created…), `X-WC-Webhook-Resource` /
 *   `-Event`, `X-WC-Webhook-ID`, `X-WC-Webhook-Delivery-ID` (one per
 *   delivery) and `X-WC-Webhook-Source` (the site — NOT trusted: the channel
 *   comes from the URL Sol gave the site, the signature proves it);
 * - creating or switching on a webhook sends a PING whose body is the form
 *   text `webhook_id=<n>` (no order in it) — answered 200, nothing recorded.
 *   A failed ping does not stop the webhook being saved;
 * - WooCommerce turns a webhook off after more than 5 failed deliveries in a
 *   row (`woocommerce_max_webhook_delivery_failures`); the nightly check
 *   switches Sol's on again and the poll brings what was missed.
 *
 * The same order reaches Sol by webhook AND by the poll (orders modified
 * since the last one): both are turned into Sol's order shape here
 * (`orderFromWoo`), and the database books an order once (channel_orders is
 * UNIQUE per channel + remote order id).
 */

import { createHmac, timingSafeEqual } from 'node:crypto'
import type { ChannelOrderInput, ChannelOrderLine, ParsedWebhook, WebhookInput } from '../types'
import { centsText, toCents } from '../money'

export function wooSignature(rawBody: string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64')
}

export function verifyWooWebhook(input: WebhookInput, secret: string): boolean {
  if (!secret) return false
  const got = (input.headers['x-wc-webhook-signature'] ?? '').trim()
  if (!got) return false
  const a = Buffer.from(got, 'utf8')
  const b = Buffer.from(wooSignature(input.rawBody, secret), 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

/** WooCommerce's ping when a webhook is saved / switched on: `webhook_id=<n>` (form text). */
export function isWooPing(rawBody: string): boolean {
  return /^webhook_id=\d+$/.test(rawBody.trim())
}

export const WOO_ORDER_TOPICS: ReadonlySet<string> = new Set(['order.created', 'order.updated'])

/** Statuses that mean the shopper paid (a pending / on-hold order is booked when it moves on). */
export const WOO_PAID_STATUSES: ReadonlySet<string> = new Set(['processing', 'completed'])

/**
 * The money came in: processing or completed, AND WooCommerce recorded when
 * it was paid. A cash-on-delivery order is 'processing' without a paid date
 * until the shop marks it completed — it is booked then.
 */
export function wooOrderPaid(o: { status?: unknown; date_paid_gmt?: unknown; date_paid?: unknown }): boolean {
  const status = typeof o.status === 'string' ? o.status : ''
  if (!WOO_PAID_STATUSES.has(status)) return false
  const paid = (typeof o.date_paid_gmt === 'string' && o.date_paid_gmt) || (typeof o.date_paid === 'string' && o.date_paid)
  return !!paid || status === 'completed'
}

/** What a non-order event means for Sol (after the signature was checked). */
export type WooDelivery =
  | { kind: 'order' }
  | { kind: 'effect'; effect: 'order_cancelled' | 'order_refunded' | 'product_deleted'; ref: string | null }
  | { kind: 'other' }

type WooLine = {
  id?: unknown
  sku?: unknown
  name?: unknown
  quantity?: unknown
  subtotal?: unknown
  total?: unknown
  total_tax?: unknown
}

export type WooOrder = {
  id?: unknown
  number?: unknown
  status?: unknown
  currency?: unknown
  date_created_gmt?: unknown
  date_paid_gmt?: unknown
  date_paid?: unknown
  date_modified_gmt?: unknown
  total?: unknown
  total_tax?: unknown
  shipping_total?: unknown
  discount_total?: unknown
  billing?: { first_name?: unknown; last_name?: unknown; email?: unknown; phone?: unknown } | null
  line_items?: WooLine[] | null
  fee_lines?: Array<{ total?: unknown }> | null
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const idText = (v: unknown): string | null =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? String(v) : typeof v === 'string' && /^\d{1,20}$/.test(v) ? v : null

/**
 * A WooCommerce order (webhook body or REST answer) → Sol's order shape, or
 * why not. Only a PAID order is booked (`wooOrderPaid`).
 *
 * WooCommerce keeps every line amount WITHOUT tax, coupons already spread
 * over the lines:
 * - a line's `subtotal` = before coupons, `total` = after; its unit price =
 *   subtotal ÷ quantity rounded up to the cent, and its discount = what
 *   brings that back to `total` exactly (a one-of-a-kind piece is quantity
 *   1: unit = subtotal, discount = subtotal − total);
 * - items_total = the lines' totals; the order discount = discount_total
 *   less what the lines carry (normally 0);
 * - shipping = shipping_total, tax = total_tax (lines + shipping), total =
 *   total. Fees (fee_lines) are not a Sol line: the database finds the
 *   totals do not add up and the order waits in Needs attention.
 */
export function orderFromWoo(o: WooOrder): { ok: true; order: ChannelOrderInput } | { ok: false; ignore: string } | { ok: false; error: string } {
  if (!o || typeof o !== 'object') return { ok: false, error: 'not_json' }
  if (!wooOrderPaid(o)) return { ok: false, ignore: `not_paid:${String(o.status ?? '')}`.slice(0, 60) }
  const id = idText(o.id)
  if (!id) return { ok: false, error: 'no_order_id' }

  const lines: ChannelOrderLine[] = []
  let itemsTotal = 0
  let lineDiscounts = 0
  for (const [i, l] of (o.line_items ?? []).entries()) {
    const qty = typeof l.quantity === 'number' ? l.quantity : Number(l.quantity)
    const sub = toCentsLoose(l.subtotal)
    const tot = toCentsLoose(l.total)
    const tax = l.total_tax == null || l.total_tax === '' ? null : toCentsLoose(l.total_tax)
    if (!Number.isInteger(qty) || qty < 1 || sub === null || tot === null || (l.total_tax != null && l.total_tax !== '' && tax === null)) {
      return { ok: false, error: `bad_line:${i}` }
    }
    const unit = Math.ceil(sub / qty)
    const disc = unit * qty - tot
    if (disc < 0) return { ok: false, error: `bad_line:${i}` }
    itemsTotal += tot
    lineDiscounts += sub - tot
    lines.push({
      remoteLineId: idText(l.id),
      sku: str(l.sku),
      title: str(l.name) ?? '(no title)',
      quantity: qty,
      unitPrice: centsText(unit),
      lineDiscount: centsText(disc),
      tax: tax === null ? null : centsText(tax),
    })
  }

  const discountTotal = toCentsLoose(o.discount_total ?? '0')
  const shipping = toCentsLoose(o.shipping_total ?? '0')
  const tax = toCentsLoose(o.total_tax ?? '0')
  const total = toCentsLoose(o.total)
  if (discountTotal === null || shipping === null || tax === null || total === null) return { ok: false, error: 'bad_amount' }
  const orderDiscount = Math.max(0, discountTotal - lineDiscounts)

  const name = [str(o.billing?.first_name), str(o.billing?.last_name)].filter(Boolean).join(' ')
  return {
    ok: true,
    order: {
      remoteOrderId: id,
      number: str(o.number) ?? (typeof o.number === 'number' ? String(o.number) : null),
      createdAt: gmt(o.date_created_gmt),
      currency: str(o.currency) ?? '',
      contact: { name: name || null, email: str(o.billing?.email), phone: str(o.billing?.phone) },
      itemsTotal: centsText(itemsTotal),
      discount: centsText(orderDiscount),
      shipping: centsText(shipping),
      tax: centsText(tax),
      total: centsText(total),
      lines,
    },
  }
}

/**
 * WooCommerce amounts are decimal strings, sometimes with more than two
 * places (a tax rounded per line: "12.345"). A third place and beyond must be
 * zeros to be taken as cents exactly; anything else is refused (never
 * rounded into a sale).
 */
export function toCentsLoose(v: unknown): number | null {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : ''
  const m = /^(\d{1,12})(?:\.(\d{1,2})(0*))?$/.exec(s)
  if (!m) return null
  return toCents(m[2] === undefined ? m[1] : `${m[1]}.${m[2]}`)
}

/** WooCommerce's *_gmt dates have no zone mark: they are UTC. */
function gmt(v: unknown): string | null {
  const s = str(v)
  if (!s) return null
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s}Z`
  return Number.isNaN(Date.parse(iso)) ? null : new Date(iso).toISOString()
}

/** What a delivery's topic + body mean (orders go to orderFromWoo). */
export function classifyWooDelivery(topic: string, body: unknown): WooDelivery {
  if (WOO_ORDER_TOPICS.has(topic)) {
    const o = (body ?? {}) as WooOrder
    const status = typeof o.status === 'string' ? o.status : ''
    // A cancelled / refunded update after the sale: noted on the order (nothing undone).
    if (topic === 'order.updated' && (status === 'cancelled' || status === 'refunded')) {
      return { kind: 'effect', effect: status === 'cancelled' ? 'order_cancelled' : 'order_refunded', ref: idText(o.id) }
    }
    return { kind: 'order' }
  }
  if (topic === 'product.deleted') {
    const id = idText((body as { id?: unknown } | null)?.id)
    return { kind: 'effect', effect: 'product_deleted', ref: id }
  }
  return { kind: 'other' }
}

/** ChannelAdapter.parseWebhook for WooCommerce (called only after the signature was checked). */
export function parseWooWebhook(input: WebhookInput): ParsedWebhook {
  const topic = (input.headers['x-wc-webhook-topic'] ?? '').trim()
  const eventId = (input.headers['x-wc-webhook-delivery-id'] ?? '').trim() || null
  if (!WOO_ORDER_TOPICS.has(topic)) return { kind: 'ignore', eventId, topic }
  if (!eventId) return { kind: 'invalid', error: 'no_delivery_id' }
  let body: WooOrder
  try {
    body = JSON.parse(input.rawBody) as WooOrder
  } catch {
    return { kind: 'invalid', error: 'not_json' }
  }
  const parsed = orderFromWoo(body)
  if (parsed.ok) return { kind: 'order', eventId: `wh:${eventId}`, topic, order: parsed.order }
  if ('ignore' in parsed) return { kind: 'ignore', eventId, topic: `${topic}:${parsed.ignore}` }
  return { kind: 'invalid', error: parsed.error }
}
