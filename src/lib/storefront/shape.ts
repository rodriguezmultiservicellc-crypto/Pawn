/**
 * Database rows → the Storefront API's JSON (contract sections 3-4). Pure.
 *
 * Only what the public views expose ever reaches these functions (the
 * views are the gate, contract section 2): never a cost, consignor,
 * customer, clerk, serial number or internal id. Money, weights, carats and
 * rates go out as four-decimal strings (dec4); moments as ISO 8601 UTC.
 */

import { parseTaxBreakdown } from '@/lib/pos/sales-tax'
import { socialLinkHost } from '@/lib/validations/inventory'
import { orderPhotoPath } from '@/lib/store/order-photos'
import { dec4, dec4OrNull } from './money'
import type { SitePieces } from './pieces'
import type { SiteStyle } from './styles'

export type ItemRow = {
  o_id: string
  o_sku: string
  o_description: string
  o_online_description: string | null
  o_category: string
  o_brand: string | null
  o_model: string | null
  o_metal: string | null
  o_karat: string | null
  o_weight_grams: number | string | null
  o_weight_dwt: number | string | null
  o_list_price: number | string
  o_condition: string | null
  o_tiktok_url: string | null
  o_instagram_url: string | null
  o_created_at: string
  o_changed_at: string
}

export type PhotoRow = { id: string; position: number; is_primary: boolean; caption: string | null }
export type StoneRow = {
  count: number
  stone_type: string | null
  cut: string | null
  carat: number | string | null
  is_total_carat: boolean
  color: string | null
  clarity: string | null
  position: number
}

const iso = (s: string) => new Date(s).toISOString()
const isoOrNull = (s: string | null | undefined) => (s ? iso(s) : null)

/** `imgBase` = `<app URL>/s/<slug>` — photos stay on Sol's stable route. */
export function shapeItem(row: ItemRow, photos: PhotoRow[], stones: StoneRow[], imgBase: string) {
  const sortedPhotos = [...photos].sort(
    (a, b) => Number(b.is_primary) - Number(a.is_primary) || a.position - b.position,
  )
  return {
    sku: row.o_sku,
    state: 'available' as const,
    title: row.o_description,
    online_description: row.o_online_description?.trim() || null,
    category: row.o_category,
    brand: row.o_brand,
    model: row.o_model,
    metal: row.o_metal,
    karat: row.o_karat,
    weight_grams: dec4OrNull(row.o_weight_grams),
    weight_dwt: dec4OrNull(row.o_weight_dwt),
    price: dec4(row.o_list_price),
    condition: row.o_condition,
    photos: sortedPhotos.map((p) => ({
      id: p.id,
      url: `${imgBase}/img/${encodeURIComponent(p.id)}`,
      position: p.position,
      primary: p.is_primary,
      caption: p.caption,
    })),
    stones: [...stones]
      .sort((a, b) => a.position - b.position)
      .map((s) => ({
        type: s.stone_type,
        count: s.count,
        shape: s.cut,
        carat: dec4OrNull(s.carat),
        total_carat: s.is_total_carat,
        color: s.color,
        clarity: s.clarity,
      })),
    // Checked again like the item page does: only the network's own https site.
    tiktok_url: row.o_tiktok_url && socialLinkHost(row.o_tiktok_url, 'tiktok.com') ? row.o_tiktok_url : null,
    instagram_url: row.o_instagram_url && socialLinkHost(row.o_instagram_url, 'instagram.com') ? row.o_instagram_url : null,
    created_at: iso(row.o_created_at),
    updated_at: iso(row.o_changed_at),
  }
}
export type ApiItem = ReturnType<typeof shapeItem>

/** A piece that left the catalog: public_sold_items (sold = sold; false = held in a checkout). */
export function shapeUnavailable(r: {
  sku: string
  description: string
  category: string
  metal: string | null
  karat: string | null
  sold: boolean
}) {
  return {
    sku: r.sku,
    state: r.sold ? ('sold' as const) : ('reserved' as const),
    title: r.description,
    category: r.category,
    metal: r.metal,
    karat: r.karat,
  }
}

/** Every order status the API answers (the /developers page lists each one). */
export const API_ORDER_STATUSES = [
  'pending', 'paid', 'ready', 'shipped', 'completed', 'cancelled', 'expired', 'needs_refund',
] as const
export type ApiOrderStatus = (typeof API_ORDER_STATUSES)[number]

/** Also storefront_order_status() in patches/0254 — change both. */
const ORDER_STATUS: Record<string, ApiOrderStatus> = {
  pending_payment: 'pending',
  paid: 'paid',
  picking: 'paid',
  ready: 'ready',
  shipped: 'shipped',
  completed: 'completed',
  cancelled: 'cancelled',
  expired: 'expired',
  needs_refund: 'needs_refund',
}
export function apiOrderStatus(status: string): ApiOrderStatus {
  return ORDER_STATUS[status] ?? 'pending'
}

function taxLines(breakdown: unknown) {
  return parseTaxBreakdown(breakdown).map((p) => ({ name: p.name, rate: dec4(p.rate), amount: dec4(p.tax) }))
}

export type OrderForApi = {
  orderNumber: string
  status: string
  paymentChoice: 'zelle' | null
  zellePayable: boolean
  fulfillment: 'pickup' | 'ship' | null
  subtotal: number
  taxAmount: number
  shippingAmount: number
  total: number
  taxBreakdown: unknown
  createdAt: string
  paidAt: string | null
  expiresAt: string
  carrier: string | null
  trackingNumber: string | null
  items: Array<{ sku: string; description: string; unitPrice: number; photoId: string | null }>
}

/**
 * `zelle` = the shop's recipient (loadShopZelle), shown only while the order can be paid by it.
 * `orderUrl` = `<app URL>/s/<slug>/order/<token>`: each line's `photo` is its main photo
 * under it (the order's own photo route, viewable with the token also after the sale);
 * null = no photos (the shop has no public slug).
 */
export function shapeOrder(o: OrderForApi, zelle: { recipient: string; name: string | null } | null, orderUrl: string | null) {
  return {
    number: o.orderNumber,
    status: apiOrderStatus(o.status),
    payment: o.paymentChoice === 'zelle' ? ('zelle' as const) : ('card' as const),
    fulfillment: o.fulfillment,
    subtotal: dec4(o.subtotal),
    tax: dec4(o.taxAmount),
    tax_lines: taxLines(o.taxBreakdown),
    shipping: dec4(o.shippingAmount),
    total: dec4(o.total),
    created_at: iso(o.createdAt),
    paid_at: isoOrNull(o.paidAt),
    expires_at: iso(o.expiresAt),
    carrier: o.carrier,
    tracking_number: o.trackingNumber,
    // Sol stores the carrier and the number, not a carrier link.
    tracking_url: null,
    items: o.items.map((i) => ({
      sku: i.sku,
      title: i.description,
      price: dec4(i.unitPrice),
      photo: orderUrl && i.photoId ? orderPhotoPath(orderUrl, i.photoId) : null,
    })),
    zelle:
      o.zellePayable && zelle
        ? { recipient: zelle.recipient, name: zelle.name, amount: dec4(o.total), memo: o.orderNumber }
        : null,
  }
}

export type QuoteJson = {
  lines: Array<{ sku: string; description: string; price: number | string; tax: number | string | null }>
  unavailable: string[]
  subtotal: number | string
  tax: number | string
  shipping: number | string
  total: number | string
  breakdown: unknown
  exempt: string | null
}

/** storefront_quote()'s JSON as the contract prints it. */
export function shapeQuote(q: QuoteJson) {
  return {
    lines: q.lines.map((l) => ({ sku: l.sku, title: l.description, price: dec4(l.price), tax: dec4OrNull(l.tax) })),
    subtotal: dec4(q.subtotal),
    shipping: dec4(q.shipping),
    tax: dec4(q.tax),
    tax_lines: taxLines(q.breakdown),
    tax_exempt_reason: q.exempt,
    total: dec4(q.total),
    unavailable: q.unavailable,
  }
}

/** The calling token's site as GET /shop needs it (shopMeta reads it). */
export type ShopSite = SiteStyle & {
  /** The website's stable id in Sol (T-6): a new token each connect, the same site. */
  id: string
  pieces: SitePieces
  webhookUrl: string | null
  hosts: string[]
  /** Always set on a live site (NOT NULL); null only when the row is gone. */
  orderPageTemplate: string | null
  productPageTemplate: string | null
}

export type ShopSource = {
  tenant: {
    name: string
    dba: string | null
    public_slug: string
    public_about: string | null
    public_hours: unknown
    address: string | null
    city: string | null
    state: string | null
    zip: string | null
    phone: string | null
    email: string | null
    logo_url: string | null
    has_pawn: boolean
    has_repair: boolean
    has_retail: boolean
    /** The Sales CRM is on: website wishes are kept (POST /wishlist, patches/0277). */
    has_clienteling?: boolean
  }
  store: {
    checkout_enabled: boolean
    pickup_enabled: boolean
    ship_enabled: boolean
    ship_flat_rate: number | string | null
    ship_free_over: number | string | null
    order_max: number | string | null
    store_return_policy_en: string | null
    store_return_policy_es: string | null
    store_shipping_policy_en: string | null
    store_shipping_policy_es: string | null
    store_tagline_en: string | null
    store_tagline_es: string | null
    store_accent_color: string | null
  } | null
  /** The shop offers Zelle (settings.zelle_recipient set). */
  zelle: boolean
  /**
   * The calling token's site: its style (patches/0256), which pieces it shows
   * (patches/0259), its webhook address (patches/0260 — never the secret) and
   * its addresses (T-3: hosts, order page, product page — null = Sol's pages).
   */
  site: ShopSite
  /**
   * The customer portal the website may link to ("My account"): Sol's portal
   * opened for the shop, or its own portal address once live — null when the
   * shop's plan has no portal link (src/lib/portal/access.ts). A LINK only:
   * no customer data ever goes through this API.
   */
  portal: { url: string } | null
  updatedAt: string
  /** appBaseUrl(): the logo route is a path on Sol (rule 41). */
  appBase: string
}

export function shapeShop(s: ShopSource) {
  const t = s.tenant
  const st = s.store
  return {
    name: t.name,
    dba: t.dba,
    slug: t.public_slug,
    about: t.public_about,
    hours: t.public_hours ?? null,
    phone: t.phone,
    email: t.email,
    address: { line1: t.address, city: t.city, state: t.state, postal: t.zip },
    logo_url: t.logo_url ? (t.logo_url.startsWith('/') ? `${s.appBase}${t.logo_url}` : t.logo_url) : null,
    modules: { pawn: t.has_pawn, repair: t.has_repair, retail: t.has_retail },
    // Show a heart and send POST /wishlist only when true (patches/0277).
    wishlist: t.has_clienteling === true,
    store: {
      checkout: st?.checkout_enabled === true,
      pickup: st?.pickup_enabled === true,
      ship: st?.ship_enabled === true,
      ship_flat_rate: dec4(st?.ship_flat_rate ?? 0),
      ship_free_over: dec4OrNull(st?.ship_free_over),
      order_max: dec4(st?.order_max ?? 0),
      payments: s.zelle ? (['card', 'zelle'] as const) : (['card'] as const),
      return_policy_en: st?.store_return_policy_en ?? null,
      return_policy_es: st?.store_return_policy_es ?? null,
      shipping_policy_en: st?.store_shipping_policy_en ?? null,
      shipping_policy_es: st?.store_shipping_policy_es ?? null,
      tagline_en: st?.store_tagline_en ?? null,
      tagline_es: st?.store_tagline_es ?? null,
      accent_color: st?.store_accent_color ?? null,
    },
    site: {
      id: s.site.id,
      style: s.site.style,
      color: s.site.color,
      pieces: s.site.pieces,
      webhook: { url: s.site.webhookUrl },
      hosts: [...s.site.hosts],
      order_page: s.site.orderPageTemplate,
      product_page: s.site.productPageTemplate,
    },
    portal: s.portal ? { url: s.portal.url } : null,
    updated_at: iso(s.updatedAt),
  }
}
