/**
 * The Shopify adapter with a FAKE Shopify behind a mocked fetch: every
 * GraphQL request is answered by operation name; nothing leaves the test.
 */
import { describe, expect, it, vi } from 'vitest'
import type { ChannelConnection, ChannelProduct } from '../types'
import { descriptionHtml, imagesKey, ShopifyAdapter } from './adapter'
import type { FetchLike } from './oauth'

const CONN: ChannelConnection = {
  id: 'ch1',
  tenantId: 't1',
  kind: 'shopify',
  shopDomain: 'x71js0-1x.myshopify.com',
  locationRef: 'gid://shopify/Location/77',
  publicationRef: 'gid://shopify/Publication/9',
}
const PRODUCT: ChannelProduct = {
  sku: 'RNG-AU-000001',
  title: '14K yellow gold ring',
  description: '14K ring.\n\nSize 7.',
  price: '450.00',
  productType: 'ring',
  tags: ['gold', '14K'],
  condition: 'used',
  imageUrls: ['https://app.example/s/eddys/img/p1', 'https://app.example/s/eddys/img/p2'],
}

type Req = { op: string; url: string; token: string; variables: Record<string, unknown> }
type Answer = { status?: number; body: unknown }

/** A fake Shopify: answers per operation name (a function may look at the variables). */
function fakeShopify(answers: Record<string, Answer | ((v: Record<string, unknown>, n: number) => Answer)>) {
  const reqs: Req[] = []
  const counts: Record<string, number> = {}
  const fetchFn: FetchLike = async (url, init) => {
    const body = JSON.parse(init.body ?? '{}') as { query: string; variables: Record<string, unknown> }
    const op = /(?:mutation|query)\s+(\w+)/.exec(body.query)?.[1] ?? '?'
    reqs.push({ op, url, token: init.headers['X-Shopify-Access-Token'], variables: body.variables })
    counts[op] = (counts[op] ?? 0) + 1
    const a = answers[op]
    if (!a) throw new Error(`unexpected ${op}`)
    const ans = typeof a === 'function' ? a(body.variables, counts[op]) : a
    return { status: ans.status ?? 200, text: async () => JSON.stringify(ans.body) }
  }
  return { fetchFn, reqs }
}

function adapter(fetchFn: FetchLike, extra: Partial<{ onUnauthorized: (c: ChannelConnection) => Promise<void> }> = {}) {
  return new ShopifyAdapter({ fetch: fetchFn, accessToken: async () => 'shpat_FAKE', ...extra })
}

const ok = (data: unknown): Answer => ({ body: { data } })
const created = ok({
  productSet: {
    product: { id: 'gid://shopify/Product/1', variants: { nodes: [{ id: 'gid://shopify/ProductVariant/2', inventoryItem: { id: 'gid://shopify/InventoryItem/3' } }] } },
    userErrors: [],
  },
})
const REMOTE = { productId: 'gid://shopify/Product/1', variantId: 'gid://shopify/ProductVariant/2', inventoryItemId: 'gid://shopify/InventoryItem/3' }

describe('ShopifyAdapter — create', () => {
  it('creates ONE product with the SKU, price, quantity at the location, photos; then publishes it', async () => {
    const { fetchFn, reqs } = fakeShopify({
      SolProductSet: created,
      SolMetafieldsSet: ok({ metafieldsSet: { metafields: [{ id: 'm' }], userErrors: [] } }),
      SolPublish: ok({ publishablePublish: { userErrors: [] } }),
    })
    const r = await adapter(fetchFn).upsertProduct(CONN, { productId: null, variantId: null, inventoryItemId: null }, PRODUCT, 1, null)
    expect(r).toEqual({ ok: true, value: REMOTE })
    expect(reqs.map((q) => q.op)).toEqual(['SolProductSet', 'SolMetafieldsSet', 'SolPublish'])
    expect(reqs[0].url).toBe('https://x71js0-1x.myshopify.com/admin/api/2026-10/graphql.json')
    expect(reqs[0].token).toBe('shpat_FAKE')
    const input = reqs[0].variables.input as Record<string, unknown>
    expect(input.status).toBe('ACTIVE')
    expect(input.descriptionHtml).toBe('<p>14K ring.</p><p>Size 7.</p>')
    const v = (input.variants as Array<Record<string, unknown>>)[0]
    expect(v.sku).toBe('RNG-AU-000001')
    expect(v.price).toBe('450.00')
    expect(v.inventoryPolicy).toBe('DENY')
    expect(v.inventoryItem).toEqual({ sku: 'RNG-AU-000001', tracked: true })
    expect(v.inventoryQuantities).toEqual([{ locationId: 'gid://shopify/Location/77', name: 'available', quantity: 1 }])
    expect((input.files as unknown[]).length).toBe(2)
    expect(reqs[2].variables).toEqual({ id: 'gid://shopify/Product/1', input: [{ publicationId: 'gid://shopify/Publication/9' }] })
  })
  it('a userError on create is a refusal (not tried again)', async () => {
    const { fetchFn } = fakeShopify({ SolProductSet: ok({ productSet: { product: null, userErrors: [{ field: ['title'], message: 'Title is too long' }] } }) })
    const r = await adapter(fetchFn).upsertProduct(CONN, { productId: null, variantId: null, inventoryItemId: null }, PRODUCT, 1, null)
    expect(r).toEqual({ ok: false, error: 'Title is too long', retryable: false })
  })
  it('THROTTLED / 5xx / no answer are worth trying again', async () => {
    const throttled = fakeShopify({ SolProductSet: { body: { errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }] } } })
    expect(await adapter(throttled.fetchFn).upsertProduct(CONN, { productId: null, variantId: null, inventoryItemId: null }, PRODUCT, 1, null)).toMatchObject({
      ok: false,
      retryable: true,
    })
    const down = fakeShopify({ SolProductSet: { status: 502, body: {} } })
    expect(await adapter(down.fetchFn).upsertProduct(CONN, { productId: null, variantId: null, inventoryItemId: null }, PRODUCT, 1, null)).toMatchObject({
      ok: false,
      retryable: true,
    })
  })
  it('a 401 is reported to the server (refresh next time) and is not retried blindly', async () => {
    const onUnauthorized = vi.fn(async () => {})
    const { fetchFn } = fakeShopify({ SolProductSet: { status: 401, body: {} } })
    const r = await adapter(fetchFn, { onUnauthorized }).upsertProduct(CONN, { productId: null, variantId: null, inventoryItemId: null }, PRODUCT, 1, null)
    expect(r).toMatchObject({ ok: false, error: 'unauthorized', retryable: false })
    expect(onUnauthorized).toHaveBeenCalledWith(CONN)
  })
  it('no token = not connected, nothing sent', async () => {
    const { fetchFn, reqs } = fakeShopify({})
    const a = new ShopifyAdapter({ fetch: fetchFn, accessToken: async () => null })
    expect(await a.setQuantity(CONN, REMOTE, 0, 1)).toEqual({ ok: false, error: 'not_connected', retryable: false })
    expect(reqs).toHaveLength(0)
  })
})

const readAnswer = (over: Record<string, unknown> = {}) =>
  ok({
    product: {
      id: REMOTE.productId,
      status: 'ACTIVE',
      metafield: { value: imagesKey(PRODUCT.imageUrls) },
      publishedOnPublication: true,
      variants: { nodes: [{ id: REMOTE.variantId, inventoryItem: { id: REMOTE.inventoryItemId } }] },
      ...over,
    },
  })
const setOk = ok({ inventorySetQuantities: { inventoryAdjustmentGroup: { id: 'g' }, userErrors: [] } })
const stale = ok({
  inventorySetQuantities: { inventoryAdjustmentGroup: null, userErrors: [{ code: 'CHANGE_FROM_QUANTITY_STALE', field: ['input'], message: 'stale' }] },
})
const level = (q: number) => ok({ inventoryItem: { id: REMOTE.inventoryItemId, inventoryLevel: { quantities: [{ name: 'available', quantity: q }] } } })

describe('ShopifyAdapter — update', () => {
  it('updates text, variant and count; photos only when they changed', async () => {
    const { fetchFn, reqs } = fakeShopify({
      SolProduct: readAnswer(),
      SolProductUpdate: ok({ productUpdate: { product: { id: REMOTE.productId, status: 'ACTIVE' }, userErrors: [] } }),
      SolVariantsUpdate: ok({ productVariantsBulkUpdate: { productVariants: [{ id: REMOTE.variantId }], userErrors: [] } }),
      SolSetQuantities: setOk,
    })
    const r = await adapter(fetchFn).upsertProduct(CONN, REMOTE, PRODUCT, 1, 1)
    expect(r).toEqual({ ok: true, value: REMOTE })
    expect(reqs.map((q) => q.op)).toEqual(['SolProduct', 'SolProductUpdate', 'SolVariantsUpdate', 'SolSetQuantities'])
    expect(reqs[2].variables.variants).toEqual([
      { id: REMOTE.variantId, price: '450.00', inventoryPolicy: 'DENY', inventoryItem: { sku: 'RNG-AU-000001', tracked: true } },
    ])
  })
  it('sends the photos (and republishes) when they changed / it was unpublished', async () => {
    const { fetchFn, reqs } = fakeShopify({
      SolProduct: readAnswer({ metafield: { value: 'old' }, publishedOnPublication: false }),
      SolProductUpdate: ok({ productUpdate: { product: null, userErrors: [] } }),
      SolVariantsUpdate: ok({ productVariantsBulkUpdate: { productVariants: [], userErrors: [] } }),
      SolProductSet: created,
      SolMetafieldsSet: ok({ metafieldsSet: { metafields: [], userErrors: [] } }),
      SolPublish: ok({ publishablePublish: { userErrors: [] } }),
      SolSetQuantities: setOk,
    })
    await adapter(fetchFn).upsertProduct(CONN, REMOTE, PRODUCT, 1, 1)
    const files = reqs.find((q) => q.op === 'SolProductSet')!
    expect(files.variables.identifier).toEqual({ id: REMOTE.productId })
    expect(Object.keys(files.variables.input as object)).toEqual(['files'])
    expect(reqs.some((q) => q.op === 'SolPublish')).toBe(true)
  })
  it('a product deleted on Shopify is created again', async () => {
    const { fetchFn, reqs } = fakeShopify({
      SolProduct: ok({ product: null }),
      SolProductSet: created,
      SolMetafieldsSet: ok({ metafieldsSet: { metafields: [], userErrors: [] } }),
      SolPublish: ok({ publishablePublish: { userErrors: [] } }),
    })
    const r = await adapter(fetchFn).upsertProduct(CONN, { ...REMOTE, productId: 'gid://shopify/Product/old' }, PRODUCT, 1, 1)
    expect(r.ok).toBe(true)
    expect(reqs.map((q) => q.op)).toContain('SolProductSet')
  })
})

describe('ShopifyAdapter — quantity compare-and-swap', () => {
  it('sends changeFromQuantity = what Sol sent last, with an idempotency key', async () => {
    const { fetchFn, reqs } = fakeShopify({ SolSetQuantities: setOk })
    expect(await adapter(fetchFn).setQuantity(CONN, REMOTE, 0, 1)).toEqual({ ok: true, value: undefined })
    const input = reqs[0].variables.input as { name: string; quantities: unknown[] }
    expect(input.name).toBe('available')
    expect(input.quantities).toEqual([{ inventoryItemId: REMOTE.inventoryItemId, locationId: CONN.locationRef, quantity: 0, changeFromQuantity: 1 }])
    expect(typeof reqs[0].variables.key).toBe('string')
  })
  it('stale, Shopify already shows the target → done', async () => {
    const { fetchFn } = fakeShopify({ SolSetQuantities: stale, SolLevel: level(0) })
    expect(await adapter(fetchFn).setQuantity(CONN, REMOTE, 0, 1)).toEqual({ ok: true, value: undefined })
  })
  it('stale, Sol wants LESS → set again from the count read', async () => {
    const { fetchFn, reqs } = fakeShopify({ SolSetQuantities: (_v, n) => (n === 1 ? stale : setOk), SolLevel: level(3) })
    expect(await adapter(fetchFn).setQuantity(CONN, REMOTE, 0, 1)).toEqual({ ok: true, value: undefined })
    const second = reqs.filter((q) => q.op === 'SolSetQuantities')[1]
    expect((second.variables.input as { quantities: Array<{ changeFromQuantity: number }> }).quantities[0].changeFromQuantity).toBe(3)
  })
  it('stale, Sol wants MORE than Shopify has (sold there) → NOT raised, tried again later', async () => {
    const { fetchFn, reqs } = fakeShopify({ SolSetQuantities: stale, SolLevel: level(0) })
    expect(await adapter(fetchFn).setQuantity(CONN, REMOTE, 1, 0)).toEqual({ ok: false, error: 'channel_count_lower:0', retryable: true })
    expect(reqs.filter((q) => q.op === 'SolSetQuantities')).toHaveLength(1)
  })
  it('not stocked at the location → a refusal the listing shows', async () => {
    const { fetchFn } = fakeShopify({ SolSetQuantities: stale, SolLevel: ok({ inventoryItem: { id: 'x', inventoryLevel: null } }) })
    expect(await adapter(fetchFn).setQuantity(CONN, REMOTE, 0, 1)).toEqual({ ok: false, error: 'not_stocked_at_location', retryable: false })
  })
})

describe('ShopifyAdapter — end', () => {
  it('sets the product to DRAFT (never deletes it)', async () => {
    const { fetchFn, reqs } = fakeShopify({ SolProductUpdate: ok({ productUpdate: { product: { id: 'p', status: 'DRAFT' }, userErrors: [] } }) })
    expect(await adapter(fetchFn).endListing(CONN, REMOTE)).toEqual({ ok: true, value: undefined })
    expect(reqs[0].variables).toEqual({ product: { id: REMOTE.productId, status: 'DRAFT' } })
  })
})

describe('helpers', () => {
  it('escapes HTML in the description', () => {
    expect(descriptionHtml('<b>14K</b> & "gold"')).toBe('<p>&lt;b&gt;14K&lt;/b&gt; &amp; &quot;gold&quot;</p>')
  })
  it('the photos key changes with the photos', () => {
    expect(imagesKey(['a', 'b'])).not.toBe(imagesKey(['a']))
    expect(imagesKey(['a', 'b'])).toBe(imagesKey(['a', 'b']))
  })
})
