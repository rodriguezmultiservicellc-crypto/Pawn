/**
 * Shopify webhooks: the HMAC on the RAW body, the order mapping, the
 * delivery id as the dedupe key, the other topics. No network.
 */
import { describe, expect, it, vi } from 'vitest'
import { ingestWebhook, type IngestRpcResult } from '../ingest'
import { ShopifyAdapter } from './adapter'
import { centsText, classifyDelivery, orderFromBody, parseShopifyWebhook, rawIdOf, toCents, verifyShopifyWebhook, webhookSignature } from './webhook'

const SECRET = 'shh_test_secret'

const ORDER = {
  id: 820982911946154508,
  admin_graphql_api_id: 'gid://shopify/Order/820982911946154508',
  name: '#1001',
  created_at: '2026-12-16T10:00:00-05:00',
  currency: 'USD',
  financial_status: 'paid',
  total_line_items_price: '500.00',
  total_discounts: '50.00',
  total_shipping_price_set: { shop_money: { amount: '10.00', currency_code: 'USD' } },
  total_tax: '32.20',
  total_price: '492.20',
  email: 'Buyer@Example.com',
  phone: null,
  customer: { first_name: 'Ana', last_name: 'Pérez', email: 'buyer@example.com', phone: '+13055551234' },
  line_items: [
    {
      id: 487817672276298554,
      admin_graphql_api_id: 'gid://shopify/LineItem/487817672276298554',
      sku: 'RNG-AU-000001',
      title: '14K ring',
      quantity: 1,
      price: '450.00',
      discount_allocations: [{ amount: '45.00' }],
      tax_lines: [{ price: '28.35' }],
    },
    {
      id: 487817672276298555,
      admin_graphql_api_id: 'gid://shopify/LineItem/487817672276298555',
      sku: 'CHN-AG-000002',
      title: 'Silver chain',
      quantity: 1,
      price: '50.00',
      discount_allocations: [{ amount: '5.00' }],
      tax_lines: [{ price: '3.15' }],
    },
  ],
}

function delivery(body: unknown, topic: string, webhookId = 'wh-1', secret = SECRET) {
  // Shopify sends big ids as bare numbers: write them the way it does.
  const rawBody = typeof body === 'string' ? body : JSON.stringify(body)
  return {
    rawBody,
    headers: {
      'x-shopify-topic': topic,
      'x-shopify-hmac-sha256': webhookSignature(rawBody, secret),
      'x-shopify-shop-domain': 'x71js0-1x.myshopify.com',
      'x-shopify-webhook-id': webhookId,
    },
  }
}

describe('signature', () => {
  it('base64 HMAC-SHA256 of the raw body with the client secret', () => {
    const d = delivery(ORDER, 'orders/create')
    expect(verifyShopifyWebhook(d, SECRET)).toBe(true)
  })
  it('refuses another secret, a changed body, no header', () => {
    expect(verifyShopifyWebhook(delivery(ORDER, 'orders/create', 'w', 'other'), SECRET)).toBe(false)
    const d = delivery(ORDER, 'orders/create')
    expect(verifyShopifyWebhook({ ...d, rawBody: d.rawBody.replace('492.20', '0.01') }, SECRET)).toBe(false)
    expect(verifyShopifyWebhook({ ...d, headers: { ...d.headers, 'x-shopify-hmac-sha256': '' } }, SECRET)).toBe(false)
    expect(verifyShopifyWebhook(d, '')).toBe(false)
  })
})

describe('order mapping', () => {
  it('maps a paid order: line discounts on the lines, totals that add up', () => {
    const r = orderFromBody(JSON.stringify(ORDER))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.order).toMatchObject({
      remoteOrderId: 'gid://shopify/Order/820982911946154508',
      number: '#1001',
      currency: 'USD',
      itemsTotal: '450.00',
      discount: '0.00',
      shipping: '10.00',
      tax: '32.20',
      total: '492.20',
      contact: { name: 'Ana Pérez', email: 'Buyer@Example.com', phone: '+13055551234' },
    })
    expect(r.order.lines[0]).toEqual({
      remoteLineId: 'gid://shopify/LineItem/487817672276298554',
      sku: 'RNG-AU-000001',
      title: '14K ring',
      quantity: 1,
      unitPrice: '450.00',
      lineDiscount: '45.00',
      tax: '28.35',
    })
    // items − discount + shipping + tax = total, as the database checks.
    const o = r.order
    expect(toCents(o.itemsTotal)! - toCents(o.discount)! + toCents(o.shipping)! + toCents(o.tax)!).toBe(toCents(o.total))
  })
  it('keeps 64-bit ids exact (never a rounded JSON number)', () => {
    const r = orderFromBody(JSON.stringify(ORDER))
    expect(r.ok && r.order.remoteOrderId.endsWith('820982911946154508')).toBe(true)
  })
  it('an order not paid yet is ignored (orders/paid books it)', () => {
    expect(orderFromBody(JSON.stringify({ ...ORDER, financial_status: 'pending' }))).toEqual({ ok: false, ignore: 'not_paid:pending' })
  })
  it('cents both ways', () => {
    expect(toCents('12.3')).toBe(1230)
    expect(toCents('12')).toBe(1200)
    expect(toCents('1.234')).toBeNull()
    expect(centsText(5)).toBe('0.05')
  })
})

describe('ingest through the adapter (the database faked)', () => {
  const adapter = new ShopifyAdapter({ fetch: async () => ({ status: 500, text: async () => '' }), accessToken: async () => null })

  it('passes X-Shopify-Webhook-Id as the event id: a repeat is answered from the first', async () => {
    const seen = new Map<string, IngestRpcResult>()
    const rpc = vi.fn(async (a: { eventId: string }) => {
      const first = seen.get(a.eventId)
      if (first) return { ...first, duplicate: true }
      const r = { orderId: 'o1', status: 'sale_created', saleId: 's1', reason: null, duplicate: false }
      seen.set(a.eventId, r)
      return r
    })
    const d = delivery(ORDER, 'orders/create', 'wh-123')
    const one = await ingestWebhook(d, { adapter, secret: SECRET, rpc })
    const two = await ingestWebhook(d, { adapter, secret: SECRET, rpc })
    expect(rpc.mock.calls[0][0]).toMatchObject({ eventId: 'wh-123', topic: 'orders/create' })
    expect(one).toEqual({ kind: 'recorded', result: { orderId: 'o1', status: 'sale_created', saleId: 's1', reason: null, duplicate: false } })
    expect(two).toMatchObject({ kind: 'recorded', result: { saleId: 's1', duplicate: true } })
  })
  it('a bad signature records nothing', async () => {
    const rpc = vi.fn()
    const d = delivery(ORDER, 'orders/create', 'wh-x', 'wrong-secret')
    expect(await ingestWebhook(d, { adapter, secret: SECRET, rpc })).toEqual({ kind: 'bad_signature' })
    expect(rpc).not.toHaveBeenCalled()
  })
  it('an order without a delivery id is invalid', () => {
    const d = delivery(ORDER, 'orders/create')
    expect(parseShopifyWebhook({ ...d, headers: { ...d.headers, 'x-shopify-webhook-id': '' } })).toEqual({ kind: 'invalid', error: 'no_webhook_id' })
  })
  it('a not-paid order is ignored, not recorded', async () => {
    const rpc = vi.fn()
    const d = delivery({ ...ORDER, financial_status: 'authorized' }, 'orders/create')
    expect(await ingestWebhook(d, { adapter, secret: SECRET, rpc })).toMatchObject({ kind: 'ignored' })
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('other topics', () => {
  it('products/delete → the product GID from the RAW number', () => {
    const raw = '{"id":788032119674292922}'
    expect(rawIdOf(raw, 'id')).toBe('788032119674292922')
    expect(classifyDelivery('products/delete', raw)).toEqual({ kind: 'effect', effect: 'product_deleted', ref: 'gid://shopify/Product/788032119674292922' })
  })
  it('refunds/create → its order', () => {
    expect(classifyDelivery('refunds/create', '{"id":1,"order_id":820982911946154508,"note":"x"}')).toEqual({
      kind: 'effect',
      effect: 'order_refunded',
      ref: 'gid://shopify/Order/820982911946154508',
    })
  })
  it('orders/cancelled → its order GID', () => {
    expect(classifyDelivery('orders/cancelled', JSON.stringify(ORDER))).toEqual({
      kind: 'effect',
      effect: 'order_cancelled',
      ref: 'gid://shopify/Order/820982911946154508',
    })
  })
  it('uninstall, privacy, orders, anything else', () => {
    expect(classifyDelivery('app/uninstalled', '{}')).toEqual({ kind: 'uninstalled' })
    expect(classifyDelivery('customers/redact', '{}')).toEqual({ kind: 'privacy' })
    expect(classifyDelivery('shop/redact', '{}')).toEqual({ kind: 'privacy' })
    expect(classifyDelivery('orders/paid', '{}')).toEqual({ kind: 'order' })
    expect(classifyDelivery('products/update', '{}')).toEqual({ kind: 'other' })
  })
})
