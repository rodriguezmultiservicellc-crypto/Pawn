import { describe, expect, it } from 'vitest'
import {
  buildFeedXml,
  feedDescription,
  feedTitle,
  googleCategory,
  googleCondition,
  itemUrl,
  productLink,
  shippingPrice,
  xmlEscape,
  type FeedItem,
  type FeedShop,
} from './feed'

const shop: FeedShop = {
  name: 'Sol Pawn & Gold',
  baseUrl: 'https://shop.example.com',
  ship: { enabled: true, flatRate: 15, freeOver: 500 },
}

const item = (over: Partial<FeedItem> = {}): FeedItem => ({
  sku: 'RNG-14K-0042',
  description: '14K yellow gold band',
  category: 'ring',
  brand: null,
  model: null,
  metal: 'yellow_gold',
  karat: '14K',
  weight_grams: 4.2,
  condition: 'used',
  list_price: 389.5,
  photoIds: ['11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222'],
  ...over,
})

describe('feed field mapping', () => {
  it('maps condition to Google vocabulary', () => {
    expect(googleCondition('new')).toBe('new')
    expect(googleCondition('restored')).toBe('refurbished')
    expect(googleCondition('vintage')).toBe('used')
    expect(googleCondition(null)).toBe('used')
  })
  it('maps jewelry categories and leaves the rest to Google', () => {
    expect(googleCategory('ring')).toBe(200)
    expect(googleCategory('chain')).toBe(196)
    expect(googleCategory('electronics')).toBeNull()
  })
  it('puts brand + model first unless the description already says them', () => {
    expect(feedTitle(item({ brand: 'Rolex', model: 'Datejust', description: 'Steel watch' }))).toBe('Rolex Datejust Steel watch')
    expect(feedTitle(item({ brand: 'Rolex', model: 'Datejust', description: 'Rolex Datejust 36mm' }))).toBe('Rolex Datejust 36mm')
    expect(feedTitle(item({ description: 'x'.repeat(200) })).length).toBe(150)
  })
  it('adds metal and weight to the description', () => {
    expect(feedDescription(item())).toBe('14K yellow gold band. 14K yellow gold, 4.2 g.')
  })
  it('charges flat shipping, free over the threshold, none when not shipping', () => {
    expect(shippingPrice(100, shop.ship)).toBe(15)
    expect(shippingPrice(500, shop.ship)).toBe(0)
    expect(shippingPrice(100, { ...shop.ship, enabled: false })).toBeNull()
  })
  it('escapes XML and strips control characters', () => {
    expect(xmlEscape(`<a href="x">Tom's & co\u0007</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;Tom&apos;s &amp; co&lt;/a&gt;')
  })
})

describe('buildFeedXml', () => {
  const xml = buildFeedXml(shop, [
    item(),
    item({ sku: 'NO-PHOTO', photoIds: [] }),
    item({ sku: 'COIN-1', category: 'coin', list_price: 1200 }),
  ])

  it('is an RSS 2.0 feed in the Google namespace', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
    expect(xml).toContain('<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">')
    expect(xml).toContain('<title>Sol Pawn &amp; Gold</title>')
  })
  it('leaves out pieces without a photo', () => {
    expect(xml).not.toContain('NO-PHOTO')
    expect(xml.match(/<item>/g)?.length).toBe(2)
  })
  it('writes the required fields with stable image addresses', () => {
    expect(xml).toContain('<g:id>RNG-14K-0042</g:id>')
    expect(xml).toContain('<g:link>https://shop.example.com/catalog/RNG-14K-0042</g:link>')
    expect(xml).toContain('<g:image_link>https://shop.example.com/img/11111111-1111-1111-1111-111111111111</g:image_link>')
    expect(xml).toContain('<g:additional_image_link>https://shop.example.com/img/22222222-2222-2222-2222-222222222222</g:additional_image_link>')
    expect(xml).toContain('<g:price>389.50 USD</g:price>')
    expect(xml).toContain('<g:availability>in_stock</g:availability>')
    expect(xml).toContain('<g:condition>used</g:condition>')
    expect(xml).toContain('<g:identifier_exists>no</g:identifier_exists>')
    expect(xml).toContain('<g:brand>Sol Pawn &amp; Gold</g:brand>')
    expect(xml).toContain('<g:google_product_category>200</g:google_product_category>')
  })
  it('prices shipping per piece', () => {
    const coin = xml.slice(xml.indexOf('<g:id>COIN-1</g:id>'))
    expect(coin).toContain('<g:price>0.00 USD</g:price></g:shipping>')
    expect(coin).not.toContain('google_product_category')
  })
})

describe('product links (Storefront API, contract decisions 3 and 4)', () => {
  const goldenShop: FeedShop = { name: 'Sol Pawn & Gold', baseUrl: 'https://shop.example.com', ship: { enabled: true, flatRate: 15, freeOver: 500 } }
  const goldenItems: FeedItem[] = [
    item({ sku: 'RNG 14K/0042', photoIds: ['p1', 'p2'] }),
    item({ sku: 'COIN-1', description: 'Coin', category: 'coin', brand: 'Mint', model: 'Eagle', metal: 'gold', karat: '22K', weight_grams: 31.1, condition: 'new', list_price: 1200, photoIds: ['p3'] }),
  ]
  /** What buildFeedXml wrote for these items BEFORE websites existed (captured from the previous commit). */
  const BEFORE_SITES = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<rss version=\"2.0\" xmlns:g=\"http://base.google.com/ns/1.0\">\n<channel>\n<title>Sol Pawn &amp; Gold</title>\n<link>https://shop.example.com</link>\n<description>Sol Pawn &amp; Gold</description>\n<item>\n<g:id>RNG 14K/0042</g:id>\n<g:title>14K yellow gold band</g:title>\n<g:description>14K yellow gold band. 14K yellow gold, 4.2 g.</g:description>\n<g:link>https://shop.example.com/catalog/RNG%2014K%2F0042</g:link>\n<g:image_link>https://shop.example.com/img/p1</g:image_link>\n<g:additional_image_link>https://shop.example.com/img/p2</g:additional_image_link>\n<g:availability>in_stock</g:availability>\n<g:price>389.50 USD</g:price>\n<g:condition>used</g:condition>\n<g:brand>Sol Pawn &amp; Gold</g:brand>\n<g:identifier_exists>no</g:identifier_exists>\n<g:google_product_category>200</g:google_product_category>\n<g:product_type>Ring</g:product_type>\n<g:shipping><g:country>US</g:country><g:price>15.00 USD</g:price></g:shipping>\n</item>\n<item>\n<g:id>COIN-1</g:id>\n<g:title>Mint Eagle Coin</g:title>\n<g:description>Coin. 22K gold, 31.1 g.</g:description>\n<g:link>https://shop.example.com/catalog/COIN-1</g:link>\n<g:image_link>https://shop.example.com/img/p3</g:image_link>\n<g:availability>in_stock</g:availability>\n<g:price>1200.00 USD</g:price>\n<g:condition>new</g:condition>\n<g:brand>Mint</g:brand>\n<g:identifier_exists>no</g:identifier_exists>\n<g:product_type>Coin</g:product_type>\n<g:shipping><g:country>US</g:country><g:price>0.00 USD</g:price></g:shipping>\n</item>\n</channel>\n</rss>\n"

  it('a shop with no website gets byte-for-byte the feed it had before', () => {
    expect(buildFeedXml(goldenShop, goldenItems)).toBe(BEFORE_SITES)
    expect(buildFeedXml({ ...goldenShop, site: null }, goldenItems)).toBe(BEFORE_SITES)
    expect(buildFeedXml({ ...goldenShop, site: undefined }, goldenItems)).toBe(BEFORE_SITES)
  })
  it("links to the site's product page when the shop has one; images and the rest stay on Sol", () => {
    const xml = buildFeedXml({ ...goldenShop, site: { productTemplate: 'https://eddysjewelers.com/p/{sku}', pieces: 'all' } }, goldenItems)
    expect(xml).toContain('<g:link>https://eddysjewelers.com/p/RNG%2014K%2F0042</g:link>')
    expect(xml).toContain('<g:link>https://eddysjewelers.com/p/COIN-1</g:link>')
    expect(xml).toContain('<g:image_link>https://shop.example.com/img/p1</g:image_link>')
    // Nothing but the two g:link lines changed.
    expect(xml.replaceAll('https://eddysjewelers.com/p/', 'https://shop.example.com/catalog/')).toBe(BEFORE_SITES)
  })
  it('productLink: the catalog page without a site, the site page with one', () => {
    const photo = { hasPhoto: true }
    expect(productLink('https://shop.example.com', 'A B', null, photo)).toBe(itemUrl('https://shop.example.com', 'A B'))
    expect(productLink('https://shop.example.com', 'A B', { productTemplate: 'https://x.com/p/{sku}', pieces: 'all' }, photo)).toBe('https://x.com/p/A%20B')
  })
  it("productLink: a piece the site does not show keeps Sol's own page (Pieces on this website, patches/0259)", () => {
    const site = { productTemplate: 'https://x.com/p/{sku}', pieces: 'with_photos' as const }
    expect(productLink('https://shop.example.com', 'A B', site, { hasPhoto: true })).toBe('https://x.com/p/A%20B')
    expect(productLink('https://shop.example.com', 'A B', site, { hasPhoto: false })).toBe(itemUrl('https://shop.example.com', 'A B'))
    // Every public piece: with or without a photo.
    expect(productLink('https://shop.example.com', 'A B', { ...site, pieces: 'all' }, { hasPhoto: false })).toBe('https://x.com/p/A%20B')
  })
  it("a site that shows only pieces with photos: the feed (photos only) links every piece to it", () => {
    const xml = buildFeedXml({ ...goldenShop, site: { productTemplate: 'https://eddysjewelers.com/p/{sku}', pieces: 'with_photos' } }, goldenItems)
    expect(xml.replaceAll('https://eddysjewelers.com/p/', 'https://shop.example.com/catalog/')).toBe(BEFORE_SITES)
  })
})
