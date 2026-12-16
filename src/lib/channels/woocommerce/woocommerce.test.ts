import { describe, expect, it } from 'vitest'
import { cleanSiteUrl, isConsumerKey, isConsumerSecret, type WooCall, type WooResponse } from './config'
import { classifyWooDelivery, isWooPing, orderFromWoo, parseWooWebhook, toCentsLoose, verifyWooWebhook, wooOrderPaid, wooSignature } from './webhook'
import { decideQuantity, productBody, WooCommerceAdapter, wooImageSrc } from './adapter'
import { checkSite, compareWooListings, ensureWooWebhooks, sortWooProducts, type WooProductRow } from './ops'
import { fixesFor } from '../shopify/ops'
import { toCents } from '../money'
import type { ChannelConnection, ChannelProduct } from '../types'

// ── Fake site ──────────────────────────────────────────────────────────────

type Seen = { method: string; path: string; query?: Record<string, unknown>; body?: unknown }
const ok = (json: unknown, totalPages: number | null = null): WooResponse => ({ ok: true, status: 200, json, totalPages })
const err = (status: number, error: string, retryable = false): WooResponse => ({ ok: false, status, error, notFound: status === 404, retryable })

function fakeCall(handler: (s: Seen) => WooResponse): { call: WooCall; seen: Seen[] } {
  const seen: Seen[] = []
  const call: WooCall = async (method, path, opts = {}) => {
    const s = { method, path, query: opts.query, body: opts.body }
    seen.push(s)
    return handler(s)
  }
  return { call, seen }
}

const CONN: ChannelConnection = { id: 'c1', tenantId: 't1', kind: 'woocommerce', shopDomain: 'https://shop.example.com', locationRef: null }
const PRODUCT: ChannelProduct = {
  sku: 'RNG-14K-0042',
  title: '14K yellow gold band',
  description: '14K ring.\n\nSize 7.',
  price: '389.50',
  productType: 'Ring',
  tags: ['Gold', '14K'],
  condition: 'used',
  imageUrls: ['https://app.example/s/eddys/img/11111111-2222-4333-8444-555555555555'],
}

// ── Site address and keys ─────────────────────────────────────────────────

describe('cleanSiteUrl', () => {
  it('keeps a https site, cut back to the site', () => {
    expect(cleanSiteUrl('https://Shop.Example.com/')).toBe('https://shop.example.com')
    expect(cleanSiteUrl('shop.example.com')).toBe('https://shop.example.com')
    expect(cleanSiteUrl('https://example.com/store/wp-admin/admin.php?page=wc-settings')).toBe('https://example.com/store')
    expect(cleanSiteUrl('https://example.com/wp-json/wc/v3/')).toBe('https://example.com')
  })
  it('refuses what Sol must not call', () => {
    expect(cleanSiteUrl('http://shop.example.com')).toBeNull()
    expect(cleanSiteUrl('https://localhost')).toBeNull()
    expect(cleanSiteUrl('https://10.0.0.5')).toBeNull()
    expect(cleanSiteUrl('https://shop.example.com:8443')).toBeNull()
    expect(cleanSiteUrl('https://user:pw@shop.example.com')).toBeNull()
    expect(cleanSiteUrl('')).toBeNull()
    expect(cleanSiteUrl(42)).toBeNull()
  })
  it('matches the database CHECK (patches/0283)', () => {
    const check = /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(\/[A-Za-z0-9._~%-]+)*$/
    for (const s of ['shop.example.com', 'https://a.b.co/x/y', 'https://example.com/store/wp-admin']) {
      const c = cleanSiteUrl(s)
      expect(c && check.test(c)).toBe(true)
    }
  })
  it('knows a consumer key and secret', () => {
    expect(isConsumerKey('ck_' + 'a'.repeat(40))).toBe(true)
    expect(isConsumerSecret('cs_' + 'b'.repeat(40))).toBe(true)
    expect(isConsumerKey('cs_' + 'a'.repeat(40))).toBe(false)
    expect(isConsumerKey('ck_short')).toBe(false)
  })
})

// ── Webhooks ──────────────────────────────────────────────────────────────

const PAID = {
  id: 727,
  number: '727',
  status: 'processing',
  currency: 'USD',
  date_created_gmt: '2026-12-16T15:00:00',
  date_paid_gmt: '2026-12-16T15:01:00',
  date_modified_gmt: '2026-12-16T15:01:05',
  total: '417.62',
  total_tax: '28.12',
  shipping_total: '10.00',
  discount_total: '10.00',
  billing: { first_name: 'Ana', last_name: 'Diaz', email: 'Ana@Example.com', phone: '8135550100' },
  line_items: [{ id: 315, sku: 'RNG-14K-0042', name: '14K yellow gold band', quantity: 1, subtotal: '389.50', total: '379.50', total_tax: '27.42' }],
}

describe('WooCommerce webhooks', () => {
  it('checks the signature on the raw body', () => {
    const body = JSON.stringify(PAID)
    const sig = wooSignature(body, 'sekret')
    expect(verifyWooWebhook({ headers: { 'x-wc-webhook-signature': sig }, rawBody: body }, 'sekret')).toBe(true)
    expect(verifyWooWebhook({ headers: { 'x-wc-webhook-signature': sig }, rawBody: body + ' ' }, 'sekret')).toBe(false)
    expect(verifyWooWebhook({ headers: { 'x-wc-webhook-signature': sig }, rawBody: body }, 'other')).toBe(false)
    expect(verifyWooWebhook({ headers: {}, rawBody: body }, 'sekret')).toBe(false)
    expect(verifyWooWebhook({ headers: { 'x-wc-webhook-signature': sig }, rawBody: body }, '')).toBe(false)
  })
  it('knows the ping', () => {
    expect(isWooPing('webhook_id=12')).toBe(true)
    expect(isWooPing('{"id":1}')).toBe(false)
  })
  it('books only a paid order', () => {
    expect(wooOrderPaid(PAID)).toBe(true)
    expect(wooOrderPaid({ ...PAID, status: 'pending', date_paid_gmt: null })).toBe(false)
    expect(wooOrderPaid({ ...PAID, status: 'on-hold' })).toBe(false)
    // Cash on delivery: processing without a paid date waits for completed.
    expect(wooOrderPaid({ ...PAID, date_paid_gmt: null })).toBe(false)
    expect(wooOrderPaid({ ...PAID, status: 'completed', date_paid_gmt: null })).toBe(true)
  })
  it('turns an order into Sol amounts that add up', () => {
    const r = orderFromWoo(PAID)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const o = r.order
    expect(o.remoteOrderId).toBe('727')
    expect(o.contact).toEqual({ name: 'Ana Diaz', email: 'Ana@Example.com', phone: '8135550100' })
    expect(o.lines).toEqual([
      { remoteLineId: '315', sku: 'RNG-14K-0042', title: '14K yellow gold band', quantity: 1, unitPrice: '389.50', lineDiscount: '10.00', tax: '27.42' },
    ])
    expect(o.itemsTotal).toBe('379.50')
    expect(o.discount).toBe('0.00')
    expect(toCents(o.itemsTotal)! - toCents(o.discount)! + toCents(o.shipping)! + toCents(o.tax)!).toBe(toCents(o.total))
    expect(o.createdAt).toBe('2026-12-16T15:00:00.000Z')
  })
  it('keeps a line exact when the subtotal does not split evenly', () => {
    const r = orderFromWoo({ ...PAID, line_items: [{ id: 1, sku: 'X', name: 'X', quantity: 3, subtotal: '10.00', total: '10.00', total_tax: '0' }] })
    expect(r.ok && r.order.lines[0]).toMatchObject({ unitPrice: '3.34', lineDiscount: '0.02' })
  })
  it('refuses amounts it cannot take exactly', () => {
    expect(toCentsLoose('12.340')).toBe(1234)
    expect(toCentsLoose('12.345')).toBeNull()
    expect(orderFromWoo({ ...PAID, total: '1.2.3' })).toEqual({ ok: false, error: 'bad_amount' })
  })
  it('classifies deliveries', () => {
    expect(classifyWooDelivery('order.created', PAID)).toEqual({ kind: 'order' })
    expect(classifyWooDelivery('order.updated', { ...PAID, status: 'refunded' })).toEqual({ kind: 'effect', effect: 'order_refunded', ref: '727' })
    expect(classifyWooDelivery('order.updated', { ...PAID, status: 'cancelled' })).toEqual({ kind: 'effect', effect: 'order_cancelled', ref: '727' })
    expect(classifyWooDelivery('product.deleted', { id: 55 })).toEqual({ kind: 'effect', effect: 'product_deleted', ref: '55' })
    expect(classifyWooDelivery('coupon.created', {})).toEqual({ kind: 'other' })
  })
  it('parses an order delivery keyed by its delivery id', () => {
    const p = parseWooWebhook({ headers: { 'x-wc-webhook-topic': 'order.created', 'x-wc-webhook-delivery-id': 'abc' }, rawBody: JSON.stringify(PAID) })
    expect(p.kind === 'order' && p.eventId).toBe('wh:abc')
    const unpaid = parseWooWebhook({
      headers: { 'x-wc-webhook-topic': 'order.created', 'x-wc-webhook-delivery-id': 'abd' },
      rawBody: JSON.stringify({ ...PAID, status: 'pending', date_paid_gmt: null }),
    })
    expect(unpaid.kind).toBe('ignore')
  })
})

// ── Adapter ───────────────────────────────────────────────────────────────

describe('decideQuantity (the compare before a write)', () => {
  it('writes when the site holds what Sol sent', () => {
    expect(decideQuantity(0, 1, 1)).toEqual({ write: true })
    expect(decideQuantity(1, null, null)).toEqual({ write: true })
  })
  it('does nothing when it is already right', () => {
    expect(decideQuantity(0, 0, 1)).toEqual({ write: false })
  })
  it('never raises a count the site lowered (an order is on its way)', () => {
    expect(decideQuantity(1, 0, 1)).toEqual({ conflict: 0 })
  })
  it('lowers a count the site raised', () => {
    expect(decideQuantity(0, 2, 1)).toEqual({ write: true })
  })
})

describe('WooCommerceAdapter', () => {
  it('names a photo the site will accept', () => {
    expect(wooImageSrc(PRODUCT.imageUrls[0])).toBe(`${PRODUCT.imageUrls[0]}.jpg?w=1600`)
    expect(wooImageSrc('https://x.test/a.png')).toBe('https://x.test/a.png')
  })

  it('creates a simple product with managed stock', async () => {
    const { call, seen } = fakeCall(() => ok({ id: 901 }))
    const a = new WooCommerceAdapter({ call: async () => call })
    const r = await a.upsertProduct(CONN, { productId: null, variantId: null, inventoryItemId: null }, PRODUCT, 1, null)
    expect(r).toEqual({ ok: true, value: { productId: '901', variantId: '901', inventoryItemId: '901' } })
    expect(seen[0].method).toBe('POST')
    expect(seen[0].body).toMatchObject({ type: 'simple', status: 'publish', sku: PRODUCT.sku, regular_price: '389.50', manage_stock: true, stock_quantity: 1, backorders: 'no' })
  })

  it('adopts its own product when a create was lost, refuses the shop\'s', async () => {
    const mine = fakeCall((s) =>
      s.method === 'POST'
        ? err(400, 'product_invalid_sku')
        : s.method === 'GET'
          ? ok([{ id: 77, manage_stock: true, stock_quantity: 1, meta_data: [{ key: '_sol_jewelry_suite', value: '1' }] }])
          : ok({ id: 77 }),
    )
    const a = new WooCommerceAdapter({ call: async () => mine.call })
    expect(await a.upsertProduct(CONN, { productId: null, variantId: null, inventoryItemId: null }, PRODUCT, 1, null)).toMatchObject({
      ok: true,
      value: { productId: '77' },
    })
    const theirs = fakeCall((s) => (s.method === 'POST' ? err(400, 'product_invalid_sku') : ok([{ id: 78, meta_data: [] }])))
    const b = new WooCommerceAdapter({ call: async () => theirs.call })
    expect(await b.upsertProduct(CONN, { productId: null, variantId: null, inventoryItemId: null }, PRODUCT, 1, null)).toMatchObject({
      ok: false,
      error: 'sku_taken_on_channel',
    })
  })

  it('updates without re-sending unchanged photos, and never raises a lowered count', async () => {
    const { call, seen } = fakeCall((s) =>
      s.method === 'GET'
        ? ok({
            id: 901,
            status: 'publish',
            manage_stock: true,
            stock_quantity: 0,
            meta_data: [
              { key: '_sol_jewelry_suite', value: '1' },
              { key: '_sol_images', value: productBody(PRODUCT, 1, true).meta_data && (productBody(PRODUCT, 1, true).meta_data as Array<{ value: string }>)[1].value },
            ],
          })
        : ok({ id: 901 }),
    )
    const a = new WooCommerceAdapter({ call: async () => call })
    const ids = { productId: '901', variantId: '901', inventoryItemId: '901' }
    const r = await a.upsertProduct(CONN, ids, PRODUCT, 1, 1)
    expect(r).toEqual({ ok: false, error: 'channel_count_lower:0', retryable: true })
    const put = seen.find((x) => x.method === 'PUT')!
    expect(put.body).not.toHaveProperty('images')
    expect(put.body).not.toHaveProperty('stock_quantity')
  })

  it('creates again a product deleted on the site', async () => {
    const { call, seen } = fakeCall((s) => (s.method === 'GET' ? err(404, 'woocommerce_rest_product_invalid_id') : ok({ id: 902 })))
    const a = new WooCommerceAdapter({ call: async () => call })
    const r = await a.upsertProduct(CONN, { productId: '901', variantId: '901', inventoryItemId: '901' }, PRODUCT, 1, 1)
    expect(r).toMatchObject({ ok: true, value: { productId: '902' } })
    expect(seen.map((x) => x.method)).toEqual(['GET', 'POST'])
  })

  it('sets a quantity after reading it, and ends as draft', async () => {
    const { call, seen } = fakeCall((s) => (s.method === 'GET' ? ok({ id: 901, manage_stock: true, stock_quantity: 1 }) : ok({ id: 901 })))
    const a = new WooCommerceAdapter({ call: async () => call })
    const ids = { productId: '901', variantId: '901', inventoryItemId: '901' }
    expect(await a.setQuantity(CONN, ids, 0, 1)).toEqual({ ok: true, value: undefined })
    expect(seen[1]).toMatchObject({ method: 'PUT', body: { stock_quantity: 0, manage_stock: true } })
    expect(await a.endListing(CONN, ids)).toEqual({ ok: true, value: undefined })
    expect(seen[2]).toMatchObject({ method: 'PUT', body: { status: 'draft' } })
  })

  it('says so when the keys are gone', async () => {
    const a = new WooCommerceAdapter({ call: async () => null })
    expect(await a.setQuantity(CONN, { productId: '1', variantId: '1', inventoryItemId: '1' }, 0, 1)).toEqual({ ok: false, error: 'not_connected', retryable: false })
  })
})

// ── Site check, webhooks, link, nightly ──────────────────────────────────

describe('checkSite', () => {
  it('passes a usable site', async () => {
    const { call } = fakeCall((s) => (s.path === '/data/currencies/current' ? ok({ code: 'USD' }) : ok([])))
    expect(await checkSite(call)).toEqual({ ok: true, data: { currency: 'USD' } })
  })
  it('names each failure', async () => {
    expect(await checkSite(fakeCall(() => err(404, 'http_404')).call)).toMatchObject({ error: 'api_not_found' })
    expect(await checkSite(fakeCall(() => err(401, 'woocommerce_rest_cannot_view')).call)).toMatchObject({ error: 'bad_keys' })
    expect(await checkSite(fakeCall((s) => (s.path === '/data/currencies/current' ? ok({ code: 'EUR' }) : ok([]))).call)).toMatchObject({
      error: 'currency_not_usd',
    })
    expect(
      await checkSite(
        fakeCall((s) => (s.method === 'POST' ? err(401, 'woocommerce_rest_authentication_error') : s.path === '/data/currencies/current' ? ok({ code: 'USD' }) : ok([]))).call,
      ),
    ).toMatchObject({ error: 'read_only_key' })
  })
})

describe('ensureWooWebhooks', () => {
  it('makes the missing ones, switches a disabled one on, deletes a duplicate', async () => {
    const url = 'https://app.example/api/webhooks/woocommerce/c1'
    const { call, seen } = fakeCall((s) =>
      s.method === 'GET'
        ? ok([
            { id: 1, topic: 'order.created', delivery_url: url, status: 'disabled' },
            { id: 2, topic: 'order.created', delivery_url: url, status: 'active' },
            { id: 3, topic: 'order.updated', delivery_url: 'https://other.example/hook', status: 'active' },
          ])
        : ok({ id: 9 }),
    )
    const r = await ensureWooWebhooks(call, url, 'sekret')
    expect(r).toEqual({ ok: true, data: { created: ['order.updated', 'product.deleted'], present: [], reactivated: ['order.created'], failed: [] } })
    expect(seen.find((x) => x.method === 'DELETE')?.path).toBe('/webhooks/2')
    expect(seen.find((x) => x.method === 'PUT')).toMatchObject({ path: '/webhooks/1', body: { status: 'active', secret: 'sekret' } })
    expect(seen.filter((x) => x.method === 'POST').every((x) => (x.body as { delivery_url: string }).delivery_url === url)).toBe(true)
  })
})

const row = (p: Partial<WooProductRow>): WooProductRow => ({
  id: 1,
  name: 'Piece',
  type: 'simple',
  status: 'publish',
  sku: 'A',
  regularPrice: '10.00',
  manageStock: true,
  stock: 1,
  ...p,
})

describe('sortWooProducts', () => {
  it('links only an exact, single, simple SKU', () => {
    const { candidates, skipped } = sortWooProducts([
      row({ id: 1, sku: 'A' }),
      row({ id: 2, sku: '' }),
      row({ id: 3, sku: 'V', type: 'variable' }),
      row({ id: 4, sku: 'D' }),
      row({ id: 5, sku: 'D' }),
      row({ id: 6, sku: 'T', status: 'trash' }),
      row({ id: 7, sku: 'N', manageStock: false, stock: null }),
    ])
    expect(candidates).toEqual([
      { sku: 'A', product_id: '1', variant_id: '1', inventory_item_id: '1', quantity: 1 },
      { sku: 'N', product_id: '7', variant_id: '7', inventory_item_id: '7', quantity: -1 },
    ])
    expect(skipped.map((s) => s.why)).toEqual(['no_sku', 'several_variants', 'duplicate_sku', 'duplicate_sku'])
  })
})

describe('compareWooListings + fixesFor', () => {
  it('finds what drifted and sends only what Sol owns', () => {
    const listings = [
      { listingId: 'l1', sku: 'A', productId: '1', pushedQuantity: 1, wantQuantity: 0, price: '10.00' },
      { listingId: 'l2', sku: 'B', productId: '2', pushedQuantity: 1, wantQuantity: 1, price: '20.00' },
      { listingId: 'l3', sku: 'C', productId: '3', pushedQuantity: 1, wantQuantity: 1, price: '30.00' },
      { listingId: 'l4', sku: 'D', productId: '4', pushedQuantity: 1, wantQuantity: 1, price: '40.00' },
    ]
    const products = new Map<string, WooProductRow>([
      ['1', row({ id: 1, sku: 'A', regularPrice: '10.00', stock: 1 })],
      ['2', row({ id: 2, sku: 'B', regularPrice: '25.00', stock: 1, status: 'draft' })],
      ['3', row({ id: 3, sku: 'C', regularPrice: '30.00', stock: 0 })],
    ])
    const drift = compareWooListings(listings, products)
    expect(drift.map((d) => `${d.listingId}:${d.kind}`)).toEqual(['l1:quantity', 'l2:not_active', 'l2:price', 'l3:quantity', 'l4:missing'])
    // Above Sol's count → a quantity push; below → only reported; price / status → an upsert.
    expect(fixesFor(drift)).toEqual({ setQuantity: ['l1'], upsert: ['l2'] })
  })
})
