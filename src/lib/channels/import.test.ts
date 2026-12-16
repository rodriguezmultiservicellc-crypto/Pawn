import { describe, expect, it } from 'vitest'
import {
  MAX_PIECES_PER_PRODUCT,
  MAX_PIECES_PER_RUN,
  candidateFromShopify,
  candidateFromWoo,
  cleanPicks,
  importPrice,
  importRefOf,
  planImport,
  plainText,
  productIdOfImportRef,
  shopifyImageAllowed,
  sortImport,
  usableChannelSku,
  wooImageAllowed,
  type ImportCandidate,
  type ImportContext,
  type ImportOffer,
  type ShopifyImportNode,
  type WooImportRow,
} from './import'

const shopNode = (over: Partial<ShopifyImportNode> = {}, qty: number | null = 2): ShopifyImportNode => ({
  id: 'gid://shopify/Product/1',
  title: '14K Cuban link chain',
  description: 'Solid gold.',
  status: 'ACTIVE',
  variantsCount: { count: 1 },
  media: {
    nodes: [
      { image: { url: 'https://cdn.shopify.com/a.jpg' } },
      { image: { url: 'https://cdn.shopify.com/a.jpg' } },
      {},
      { image: null },
      { image: { url: 'https://cdn.shopify.com/b.jpg' } },
    ],
  },
  variants: {
    nodes: [
      {
        id: 'gid://shopify/ProductVariant/11',
        sku: ' CH-1 ',
        price: '1250.5',
        inventoryItem: {
          id: 'gid://shopify/InventoryItem/111',
          inventoryLevel: qty === null ? null : { quantities: [{ name: 'available', quantity: qty }] },
        },
      },
    ],
  },
  ...over,
})

const wooRow = (over: Partial<WooImportRow> = {}): WooImportRow => ({
  id: 45,
  name: 'Rose &amp; gold ring',
  type: 'simple',
  status: 'publish',
  sku: 'R-45',
  regularPrice: '300',
  price: '250',
  manageStock: true,
  stock: 3,
  stockStatus: 'instock',
  description: '<p>Pretty <b>ring</b>.</p><p>Size&nbsp;7</p>',
  shortDescription: '',
  images: ['https://shop.example.com/wp-content/uploads/r.jpg', 'http://shop.example.com/x.jpg'],
  ...over,
})

const ctx = (over: Partial<ImportContext> = {}): ImportContext => ({
  kind: 'shopify',
  linkedProductIds: new Set(),
  importedProductIds: new Set(),
  liveSkus: new Set(),
  ...over,
})

describe('plainText', () => {
  it('strips tags, keeps paragraphs, decodes entities', () => {
    expect(plainText('<p>Pretty <b>ring</b>.</p><p>Size&nbsp;7 &amp; &#8220;new&#8221;</p>')).toBe('Pretty ring.\nSize 7 & “new”')
  })
  it('drops script and style, caps the length', () => {
    expect(plainText('<style>a{}</style>Hi<script>x()</script>')).toBe('Hi')
    expect(plainText('a'.repeat(6000)).length).toBe(5000)
    expect(plainText(null)).toBe('')
  })
})

describe('importPrice', () => {
  it('decimal strings only, positive, two decimals', () => {
    expect(importPrice('1250.5')).toBe('1250.50')
    expect(importPrice('0')).toBeNull()
    expect(importPrice('')).toBeNull()
    expect(importPrice('19.999')).toBeNull()
    expect(importPrice('abc')).toBeNull()
  })
})

describe('candidateFromShopify', () => {
  it('normalizes one product', () => {
    const c = candidateFromShopify(shopNode())
    expect(c).toMatchObject({
      remoteProductId: 'gid://shopify/Product/1',
      remoteVariantId: 'gid://shopify/ProductVariant/11',
      remoteInventoryItemId: 'gid://shopify/InventoryItem/111',
      sku: 'CH-1',
      price: '1250.50',
      quantity: 2,
      quantityUnknown: false,
      active: true,
      singleVariant: true,
      atLocation: true,
    })
    expect(c.imageUrls).toEqual(['https://cdn.shopify.com/a.jpg', 'https://cdn.shopify.com/b.jpg'])
  })
  it('not stocked at the location / several variants / draft', () => {
    expect(candidateFromShopify(shopNode({}, null)).atLocation).toBe(false)
    expect(candidateFromShopify(shopNode({ variantsCount: { count: 3 } })).singleVariant).toBe(false)
    expect(candidateFromShopify(shopNode({ status: 'DRAFT' })).active).toBe(false)
  })
})

describe('candidateFromWoo', () => {
  it('normalizes one product (regular price, ids x3, HTML stripped)', () => {
    const c = candidateFromWoo(wooRow())
    expect(c).toMatchObject({
      remoteProductId: '45',
      remoteVariantId: '45',
      remoteInventoryItemId: '45',
      title: 'Rose & gold ring',
      sku: 'R-45',
      price: '300.00',
      quantity: 3,
      quantityUnknown: false,
      description: 'Pretty ring.\nSize 7',
      active: true,
      singleVariant: true,
    })
    expect(c.imageUrls).toEqual(['https://shop.example.com/wp-content/uploads/r.jpg'])
  })
  it('stock not managed = 1 and flagged; out of stock = 0', () => {
    expect(candidateFromWoo(wooRow({ manageStock: false, stock: null }))).toMatchObject({ quantity: 1, quantityUnknown: true })
    expect(candidateFromWoo(wooRow({ manageStock: false, stockStatus: 'outofstock' })).quantity).toBe(0)
  })
  it('falls back to the sale price, then none', () => {
    expect(candidateFromWoo(wooRow({ regularPrice: '' })).price).toBe('250.00')
    expect(candidateFromWoo(wooRow({ regularPrice: '', price: '' })).price).toBeNull()
  })
})

describe('sortImport', () => {
  const base = candidateFromShopify(shopNode())
  const with_ = (o: Partial<ImportCandidate>): ImportCandidate => ({ ...base, ...o })
  it('offers an importable product with its piece count', () => {
    const r = sortImport([base], ctx())
    expect(r.skipped).toEqual([])
    expect(r.offered[0].pieces).toBe(2)
  })
  it('every skip reason, in order', () => {
    const why = (c: ImportCandidate, x: Partial<ImportContext> = {}) => sortImport([c], ctx(x)).skipped[0]?.why
    expect(why(base, { linkedProductIds: new Set([base.remoteProductId]) })).toBe('already_linked')
    expect(why(base, { importedProductIds: new Set([base.remoteProductId]) })).toBe('already_imported')
    expect(why(with_({ active: false }))).toBe('not_active')
    expect(why(with_({ singleVariant: false }))).toBe('several_variants')
    expect(why(with_({ singleVariant: false }), { kind: 'woocommerce' })).toBe('not_simple')
    expect(why(with_({ atLocation: false }))).toBe('not_at_location')
    expect(why(base, { liveSkus: new Set(['CH-1']) })).toBe('sku_in_sol')
    expect(why(with_({ quantity: 0 }))).toBe('out_of_stock')
    expect(why(with_({ quantity: -2 }))).toBe('out_of_stock')
    expect(why(with_({ price: null }))).toBe('no_price')
    expect(why(with_({ quantity: MAX_PIECES_PER_PRODUCT + 1 }))).toBe('too_many_pieces')
  })
  it('a product with no SKU is still offered', () => {
    expect(sortImport([with_({ sku: null })], ctx()).offered).toHaveLength(1)
  })
})

describe('usableChannelSku', () => {
  it('keeps plain SKUs, refuses Sol-shaped and unsafe ones', () => {
    expect(usableChannelSku('CH-1')).toBe(true)
    expect(usableChannelSku('INV-000123')).toBe(false)
    expect(usableChannelSku('inv-9')).toBe(false)
    expect(usableChannelSku('a"b')).toBe(false)
    expect(usableChannelSku('a\\b')).toBe(false)
    expect(usableChannelSku('x'.repeat(101))).toBe(false)
    expect(usableChannelSku(null)).toBe(false)
  })
})

describe('planImport', () => {
  const offer = (id: string, sku: string | null, pieces: number): ImportOffer => ({
    ...candidateFromShopify(shopNode({ id })),
    sku,
    pieces,
  })
  it('piece 1 keeps a free channel SKU, the others are numbered by Sol', () => {
    const r = planImport([offer('p1', 'CH-1', 3)], new Set())
    expect(r.ok && r.products[0].pieces).toEqual([
      { n: 1, sku: 'CH-1' },
      { n: 2, sku: '' },
      { n: 3, sku: '' },
    ])
    expect(r.ok && r.pieceCount).toBe(3)
  })
  it('a SKU used in Sol (deleted too), by an earlier product of the run, or unusable → Sol numbers it', () => {
    const r = planImport([offer('p1', 'USED', 1), offer('p2', 'DUP', 1), offer('p3', 'DUP', 1), offer('p4', null, 1), offer('p5', 'INV-000001', 1)], new Set(['USED']))
    expect(r.ok && r.products.map((p) => [p.pieces[0].sku, p.keepsSku])).toEqual([
      ['', false],
      ['DUP', true],
      ['', false],
      ['', false],
      ['', false],
    ])
  })
  it('refuses an empty or too large run as a whole', () => {
    expect(planImport([], new Set())).toMatchObject({ ok: false, error: 'nothing_picked' })
    const many = Array.from({ length: 5 }, (_, i) => offer(`p${i}`, null, MAX_PIECES_PER_PRODUCT))
    expect(planImport(many, new Set())).toMatchObject({ ok: false, error: 'too_many_pieces_in_run', pieceCount: 250, max: MAX_PIECES_PER_RUN })
  })
})

describe('import refs', () => {
  it('round-trips the product id', () => {
    expect(importRefOf('gid://shopify/Product/9', 2)).toBe('gid://shopify/Product/9#2')
    expect(productIdOfImportRef('gid://shopify/Product/9#2')).toBe('gid://shopify/Product/9')
    expect(productIdOfImportRef('45#1')).toBe('45')
    expect(productIdOfImportRef('nohash')).toBeNull()
    expect(productIdOfImportRef(null)).toBeNull()
  })
})

describe('picture hosts', () => {
  it('Shopify: cdn.shopify.com over https only', () => {
    expect(shopifyImageAllowed('https://cdn.shopify.com/s/files/1/a.jpg?v=1')).toBe('https://cdn.shopify.com/s/files/1/a.jpg?v=1')
    expect(shopifyImageAllowed('http://cdn.shopify.com/a.jpg')).toBeNull()
    expect(shopifyImageAllowed('https://cdn.shopify.com.evil.com/a.jpg')).toBeNull()
    expect(shopifyImageAllowed('https://evil.com/cdn.shopify.com/a.jpg')).toBeNull()
    expect(shopifyImageAllowed('https://cdn.shopify.com:8443/a.jpg')).toBeNull()
    expect(shopifyImageAllowed('not a url')).toBeNull()
  })
  it('WooCommerce: the site host and its subdomains only', () => {
    const site = 'https://shop.example.com'
    expect(wooImageAllowed(site, 'https://shop.example.com/wp-content/a.jpg')).not.toBeNull()
    expect(wooImageAllowed(site, 'https://cdn.shop.example.com/a.jpg')).not.toBeNull()
    expect(wooImageAllowed(site, 'https://example.com/a.jpg')).toBeNull()
    expect(wooImageAllowed(site, 'https://i0.wp.com/shop.example.com/a.jpg')).toBeNull()
    expect(wooImageAllowed(site, 'https://evilshop.example.com.evil.io/a.jpg')).toBeNull()
    expect(wooImageAllowed(site, 'http://shop.example.com/a.jpg')).toBeNull()
    expect(wooImageAllowed(site, 'https://user@shop.example.com/a.jpg')).toBeNull()
    expect(wooImageAllowed('https://example.com/shop', 'https://example.com/wp-content/a.jpg')).not.toBeNull()
  })
})

describe('cleanPicks', () => {
  it('per-channel id shapes, deduplicated, capped', () => {
    expect(cleanPicks('shopify', ['gid://shopify/Product/1', 'gid://shopify/Product/1'])).toEqual(['gid://shopify/Product/1'])
    expect(cleanPicks('shopify', ['1'])).toBeNull()
    expect(cleanPicks('woocommerce', ['45', '46'])).toEqual(['45', '46'])
    expect(cleanPicks('woocommerce', ['gid://shopify/Product/1'])).toBeNull()
    expect(cleanPicks('woocommerce', [])).toBeNull()
    expect(cleanPicks('woocommerce', 'x')).toBeNull()
    expect(cleanPicks('woocommerce', Array.from({ length: 201 }, (_, i) => String(i + 1)))).toBeNull()
  })
})
