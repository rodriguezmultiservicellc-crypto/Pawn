import { describe, expect, it } from 'vitest'
import {
  apiOrderStatus,
  shapeItem,
  shapeOrder,
  shapeQuote,
  shapeShop,
  shapeUnavailable,
  type ItemRow,
  type ShopSite,
} from './shape'

const row: ItemRow = {
  o_id: '11111111-1111-1111-1111-111111111111',
  o_sku: 'INV-004512',
  o_description: '14K yellow gold oval halo ring',
  o_online_description: null,
  o_category: 'ring',
  o_brand: null,
  o_model: null,
  o_metal: 'gold',
  o_karat: '14K',
  o_weight_grams: 3.21,
  o_weight_dwt: 2.064,
  o_list_price: 1250,
  o_condition: 'used',
  o_tiktok_url: 'https://www.tiktok.com/@eddys/video/1',
  o_instagram_url: 'https://evil.example.com/p/1',
  o_created_at: '2026-12-01T10:00:00+00:00',
  o_changed_at: '2026-12-15T14:03:11.204123+00:00',
}

describe('shapeItem', () => {
  it('is the contract item: strings for money and weights, photos by Sol URL, never an internal id', () => {
    const item = shapeItem(
      row,
      [{ id: 'p2', position: 1, is_primary: false, caption: null }, { id: 'p1', position: 0, is_primary: true, caption: 'Front' }],
      [{ count: 1, stone_type: 'diamond', cut: 'oval', carat: 0.5, is_total_carat: false, color: 'G', clarity: 'VS2', position: 0 }],
      'https://app.soljewelrysuite.com/s/eddys',
    )
    expect(item).toEqual({
      sku: 'INV-004512',
      state: 'available',
      title: '14K yellow gold oval halo ring',
      online_description: null,
      category: 'ring',
      brand: null,
      model: null,
      metal: 'gold',
      karat: '14K',
      weight_grams: '3.2100',
      weight_dwt: '2.0640',
      price: '1250.0000',
      condition: 'used',
      photos: [
        { id: 'p1', url: 'https://app.soljewelrysuite.com/s/eddys/img/p1', position: 0, primary: true, caption: 'Front' },
        { id: 'p2', url: 'https://app.soljewelrysuite.com/s/eddys/img/p2', position: 1, primary: false, caption: null },
      ],
      stones: [{ type: 'diamond', count: 1, shape: 'oval', carat: '0.5000', total_carat: false, color: 'G', clarity: 'VS2' }],
      tiktok_url: 'https://www.tiktok.com/@eddys/video/1',
      instagram_url: null,
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-15T14:03:11.204Z',
    })
    expect(JSON.stringify(item)).not.toContain('11111111')
  })
})

describe('shapeUnavailable', () => {
  it('sold or reserved, with what the page needs to stay up', () => {
    expect(shapeUnavailable({ sku: 'A', description: 'Ring', category: 'ring', metal: 'gold', karat: '14K', sold: true }))
      .toEqual({ sku: 'A', state: 'sold', title: 'Ring', category: 'ring', metal: 'gold', karat: '14K' })
    expect(shapeUnavailable({ sku: 'A', description: 'Ring', category: 'ring', metal: null, karat: null, sold: false }).state).toBe('reserved')
  })
})

describe('apiOrderStatus', () => {
  it('maps Sol statuses to the contract', () => {
    expect(apiOrderStatus('pending_payment')).toBe('pending')
    expect(apiOrderStatus('paid')).toBe('paid')
    expect(apiOrderStatus('picking')).toBe('paid')
    expect(apiOrderStatus('ready')).toBe('ready')
    expect(apiOrderStatus('shipped')).toBe('shipped')
    expect(apiOrderStatus('completed')).toBe('completed')
    expect(apiOrderStatus('cancelled')).toBe('cancelled')
    expect(apiOrderStatus('expired')).toBe('expired')
    expect(apiOrderStatus('needs_refund')).toBe('needs_refund')
  })
})

describe('shapeOrder', () => {
  const order = {
    orderNumber: 'WO-000123',
    status: 'pending_payment',
    paymentChoice: 'zelle' as const,
    zellePayable: true,
    fulfillment: 'pickup' as const,
    subtotal: 1250,
    taxAmount: 93.75,
    shippingAmount: 0,
    total: 1343.75,
    taxBreakdown: [
      { name: 'Florida', level: 'state', rate: 0.06, taxable: 1250, tax: 75 },
      { name: 'Hillsborough', level: 'county', rate: 0.015, taxable: 1250, tax: 18.75 },
    ],
    createdAt: '2026-12-15T14:00:00+00:00',
    paidAt: null,
    expiresAt: '2026-12-16T14:00:00+00:00',
    carrier: null,
    trackingNumber: null,
    items: [
      { sku: 'INV-004512', description: 'Ring', unitPrice: 1250, photoId: '6f1c2a9e-1b2c-4d3e-8f40-5a6b7c8d9e01' },
      { sku: 'INV-004513', description: 'Chain', unitPrice: 0, photoId: null },
    ],
  }
  const ORDER_URL = 'https://app.example.com/s/eddys/order/q3Jx8Vn2KpL5wR9tY1bC4dF7gH0jM6sA2eU8iO3zX5c'
  it('is the shopper view with the Zelle instructions while payable', () => {
    expect(shapeOrder(order, { recipient: 'pay@eddys.com', name: "Eddy's Jewelers" }, ORDER_URL)).toEqual({
      number: 'WO-000123',
      status: 'pending',
      payment: 'zelle',
      fulfillment: 'pickup',
      subtotal: '1250.0000',
      tax: '93.7500',
      tax_lines: [
        { name: 'Florida', rate: '0.0600', amount: '75.0000' },
        { name: 'Hillsborough', rate: '0.0150', amount: '18.7500' },
      ],
      shipping: '0.0000',
      total: '1343.7500',
      created_at: '2026-12-15T14:00:00.000Z',
      paid_at: null,
      expires_at: '2026-12-16T14:00:00.000Z',
      carrier: null,
      tracking_number: null,
      tracking_url: null,
      items: [
        { sku: 'INV-004512', title: 'Ring', price: '1250.0000', photo: ORDER_URL + '/img/6f1c2a9e-1b2c-4d3e-8f40-5a6b7c8d9e01' },
        { sku: 'INV-004513', title: 'Chain', price: '0.0000', photo: null },
      ],
      zelle: { recipient: 'pay@eddys.com', name: "Eddy's Jewelers", amount: '1343.7500', memo: 'WO-000123' },
    })
  })
  it('no Zelle block once it is not payable, or for a card order', () => {
    expect(shapeOrder({ ...order, zellePayable: false }, { recipient: 'x', name: null }, ORDER_URL).zelle).toBeNull()
    expect(shapeOrder({ ...order, paymentChoice: null, zellePayable: false }, null, ORDER_URL).payment).toBe('card')
  })
  it('no photo addresses without the order page address (no public slug)', () => {
    expect(shapeOrder(order, null, null).items.map((i) => i.photo)).toEqual([null, null])
  })
})

describe('shapeQuote', () => {
  it('prints the database quote', () => {
    expect(
      shapeQuote({
        lines: [{ sku: 'A', description: 'Ring', price: 1250, tax: 93.75 }],
        unavailable: ['B'],
        subtotal: 1250, tax: 93.75, shipping: 0, total: 1343.75,
        breakdown: [{ name: 'Florida', level: 'state', rate: 0.06, taxable: 1250, tax: 75 }],
        exempt: null,
      }),
    ).toEqual({
      lines: [{ sku: 'A', title: 'Ring', price: '1250.0000', tax: '93.7500' }],
      subtotal: '1250.0000',
      shipping: '0.0000',
      tax: '93.7500',
      tax_lines: [{ name: 'Florida', rate: '0.0600', amount: '75.0000' }],
      tax_exempt_reason: null,
      total: '1343.7500',
      unavailable: ['B'],
    })
  })
  it('a line with no per-line split says null', () => {
    const q = shapeQuote({ lines: [{ sku: 'A', description: 'R', price: 10, tax: null }], unavailable: [], subtotal: 10, tax: 0.7, shipping: 0, total: 10.7, breakdown: null, exempt: null })
    expect(q.lines[0].tax).toBeNull()
    expect(q.tax_lines).toEqual([])
  })
})

describe('shapeShop', () => {
  it('is the contract shop', () => {
    const shop = shapeShop({
      tenant: {
        name: "Eddy's Jewelers", dba: null, public_slug: 'eddys', public_about: 'About', public_hours: { mon: { open: '10:00', close: '18:00', closed: false } },
        address: '123 Main St', city: 'Tampa', state: 'FL', zip: '33602', phone: '813', email: 'e@x.com',
        logo_url: '/api/shop-logo/t1?v=3', has_pawn: true, has_repair: true, has_retail: true,
      },
      store: {
        checkout_enabled: true, pickup_enabled: true, ship_enabled: true, ship_flat_rate: 15, ship_free_over: 500, order_max: 25000,
        store_return_policy_en: 'r', store_return_policy_es: 're', store_shipping_policy_en: 's', store_shipping_policy_es: 'se',
        store_tagline_en: 't', store_tagline_es: 'te', store_accent_color: '#C9A227',
      },
      zelle: false,
      site: {
        id: 'site-1', style: 'modern', color: 'sand', pieces: 'with_photos', webhookUrl: 'https://hooks.example.com/sol',
        hosts: ['eddysjewelers.com', 'www.eddysjewelers.com'],
        orderPageTemplate: 'https://eddysjewelers.com/order/{token}',
        productPageTemplate: 'https://eddysjewelers.com/shop/{sku}',
      },
      portal: { url: 'https://app.soljewelrysuite.com/portal/login?shop=eddys' },
      updatedAt: '2026-12-15T14:00:00+00:00',
      appBase: 'https://app.soljewelrysuite.com',
    })
    expect(shop).toMatchObject({
      name: "Eddy's Jewelers", slug: 'eddys', hours: { mon: { open: '10:00', close: '18:00', closed: false } },
      address: { line1: '123 Main St', city: 'Tampa', state: 'FL', postal: '33602' },
      logo_url: 'https://app.soljewelrysuite.com/api/shop-logo/t1?v=3',
      modules: { pawn: true, repair: true, retail: true },
      store: { checkout: true, pickup: true, ship: true, ship_flat_rate: '15.0000', ship_free_over: '500.0000', order_max: '25000.0000', payments: ['card'], accent_color: '#C9A227' },
      updated_at: '2026-12-15T14:00:00.000Z',
    })
    // The calling site's style + its pieces, exactly these keys (contract: GET /shop.site; patches/0259).
    expect(shop.site).toEqual({
      id: 'site-1', style: 'modern', color: 'sand', pieces: 'with_photos', webhook: { url: 'https://hooks.example.com/sol' },
      // T-3: the site's own addresses.
      hosts: ['eddysjewelers.com', 'www.eddysjewelers.com'],
      order_page: 'https://eddysjewelers.com/order/{token}',
      product_page: 'https://eddysjewelers.com/shop/{sku}',
    })
    expect(Object.keys(shop)).toContain('site')
    // The portal is a LINK only (portal plan, decision 1).
    expect(shop.portal).toEqual({ url: 'https://app.soljewelrysuite.com/portal/login?shop=eddys' })
  })

  it('site comes through as the pair + pieces, never other fields of the site row', () => {
    const shop = shapeShop({
      tenant: {
        name: 'S', dba: null, public_slug: 's', public_about: null, public_hours: null, address: null, city: null,
        state: null, zip: null, phone: null, email: null, logo_url: null, has_pawn: false, has_repair: false, has_retail: true,
      },
      store: null,
      zelle: false,
      site: {
        id: 'site-2', style: 'luxe', color: 'noir', pieces: 'all', webhookUrl: null, hosts: ['x.com'],
        orderPageTemplate: 'https://x.com/o/{token}', productPageTemplate: null, webhookSecret: 'whsec_x', token_hash: 'h',
      } as unknown as ShopSite,
      portal: null,
      updatedAt: '2026-12-15T14:00:00+00:00',
      appBase: 'https://app.soljewelrysuite.com',
    })
    // product_page null = the feed and canonicals stay on Sol's own pages.
    expect(shop.site).toEqual({ id: 'site-2', style: 'luxe', color: 'noir', pieces: 'all', webhook: { url: null }, hosts: ['x.com'], order_page: 'https://x.com/o/{token}', product_page: null })
    expect(JSON.stringify(shop)).not.toContain('whsec_')
    // A plan without the portal link: null, never left out.
    expect(shop.portal).toBeNull()
  })
})
