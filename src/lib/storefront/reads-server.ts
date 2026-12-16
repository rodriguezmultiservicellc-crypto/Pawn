import 'server-only'

/**
 * The Storefront API's reads (contract section 3). ONLY the public views
 * and storefront_items_page() / storefront_sold_item() (which read
 * public_catalog_items / public_sold_items) — the views are the gate:
 * firearms, hidden, pledged, held, unpriced pieces and every cost /
 * consignor / customer / clerk field never reach here. Both functions take
 * the CALLING site: a piece outside the site's set (patches/0259, "Pieces on
 * this website") is never listed and never found (404).
 * storefront-reads.test.ts fails if this file names anything else.
 * The order view and the shop's Zelle / updated_at come from orders.ts,
 * live-orders.ts and links-server.ts, which already serve Sol's own pages;
 * GET /shop.portal (a LINK to the customer portal, never customer data) from
 * src/lib/portal/access-server.ts.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { appBaseUrl, loadOrderByToken, orderStatusPath } from '@/lib/store/orders'
import { loadShopZelle } from '@/lib/store/live-orders'
import { catalogSearchLiteral } from '@/lib/tenant-resolver'
import type { Database } from '@/types/database'
import { decodeCursor, encodeCursor } from './cursor'
import { shopMeta } from './links-server'
import { portalLinkForShop } from '@/lib/portal/access-server'
import { isSiteOrder } from './sites'
import {
  shapeItem,
  shapeOrder,
  shapeShop,
  shapeUnavailable,
  type ApiItem,
  type ItemRow,
  type PhotoRow,
  type StoneRow,
} from './shape'
import type { ItemsQuery } from './validation'

type ItemsPageArgs = Database['public']['Functions']['storefront_items_page']['Args']
type SoldItemArgs = Database['public']['Functions']['storefront_sold_item']['Args']

const TENANT_COLS =
  'id, name, dba, public_slug, public_about, public_hours, address, city, state, zip, phone, email, logo_url, has_pawn, has_repair, has_retail, public_catalog_enabled'

async function publicTenantRow(tenantId: string) {
  const { data, error } = await createAdminClient()
    .from('public_tenants')
    .select(TENANT_COLS)
    .eq('id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`public_tenants: ${error.message}`)
  return data
}

/** The shop's slug while its public catalog is on; null = 403 catalog_off. */
export async function requireCatalog(tenantId: string): Promise<{ slug: string } | null> {
  const t = await publicTenantRow(tenantId)
  return t?.public_slug && t.has_retail && t.public_catalog_enabled ? { slug: t.public_slug } : null
}

/** Checkout / pickup / ship as the shop's public settings say them. */
export async function loadStoreFlags(tenantId: string): Promise<{ checkout: boolean; pickup: boolean; ship: boolean }> {
  const { data, error } = await createAdminClient()
    .from('public_store_settings')
    .select('checkout_enabled, pickup_enabled, ship_enabled')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`public_store_settings: ${error.message}`)
  return { checkout: data?.checkout_enabled === true, pickup: data?.pickup_enabled === true, ship: data?.ship_enabled === true }
}

/** `siteId` = the calling token's site: GET /shop.site is ITS style (patches/0256). */
export async function loadShopForApi(tenantId: string, siteId: string) {
  const t = await publicTenantRow(tenantId)
  if (!t?.id || !t.name || !t.public_slug || !t.has_retail || !t.public_catalog_enabled) return null
  const [{ data: store, error }, meta, portal] = await Promise.all([
    createAdminClient()
      .from('public_store_settings')
      .select('checkout_enabled, pickup_enabled, ship_enabled, ship_flat_rate, ship_free_over, order_max, store_return_policy_en, store_return_policy_es, store_shipping_policy_en, store_shipping_policy_es, store_tagline_en, store_tagline_es, store_accent_color')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    shopMeta(tenantId, siteId),
    // A link to the portal only — never customer data (portal plan, decision 1).
    portalLinkForShop(tenantId, t.public_slug),
  ])
  if (error) throw new Error(`public_store_settings: ${error.message}`)
  return shapeShop({
    tenant: {
      name: t.name,
      dba: t.dba,
      public_slug: t.public_slug,
      public_about: t.public_about,
      public_hours: t.public_hours,
      address: t.address,
      city: t.city,
      state: t.state,
      zip: t.zip,
      phone: t.phone,
      email: t.email,
      logo_url: t.logo_url,
      has_pawn: t.has_pawn === true,
      has_repair: t.has_repair === true,
      has_retail: true,
      has_clienteling: meta.wishlist,
    },
    store: store
      ? {
          checkout_enabled: store.checkout_enabled === true,
          pickup_enabled: store.pickup_enabled === true,
          ship_enabled: store.ship_enabled === true,
          ship_flat_rate: store.ship_flat_rate,
          ship_free_over: store.ship_free_over,
          order_max: store.order_max,
          store_return_policy_en: store.store_return_policy_en,
          store_return_policy_es: store.store_return_policy_es,
          store_shipping_policy_en: store.store_shipping_policy_en,
          store_shipping_policy_es: store.store_shipping_policy_es,
          store_tagline_en: store.store_tagline_en,
          store_tagline_es: store.store_tagline_es,
          store_accent_color: store.store_accent_color,
        }
      : null,
    zelle: meta.zelle,
    site: meta.site,
    portal,
    updatedAt: meta.updatedAt,
    appBase: appBaseUrl(),
  })
}

type PageArgs = {
  sku?: string
  query?: ItemsQuery
  after?: { at: string; sku: string } | null
  limit: number
}

async function itemsPage(tenantId: string, siteId: string, a: PageArgs): Promise<ItemRow[]> {
  const q = a.query
  // NULL = no filter (the generated Args type does not say so). Prices go as
  // the text the website sent — PostgREST hands them to NUMERIC unrounded.
  // p_site_id = the calling site: its "Pieces on this website" (patches/0259).
  const args = {
    p_site_id: siteId,
    p_tenant_id: tenantId,
    p_sku: a.sku ?? null,
    p_category: q?.category ?? null,
    p_metal: q?.metal ?? null,
    p_words: catalogSearchLiteral(q?.q),
    p_min: q?.min_price ?? null,
    p_max: q?.max_price ?? null,
    p_since: q?.updated_since ?? null,
    p_after_at: a.after?.at ?? null,
    p_after_sku: a.after?.sku ?? null,
    p_limit: a.limit,
  } as unknown as ItemsPageArgs
  const { data, error } = await createAdminClient().rpc('storefront_items_page', args)
  if (error) throw new Error(`storefront_items_page: ${error.message}`)
  return (data ?? []) as ItemRow[]
}

/** Photos and stones of these pieces (UUIDs the database just returned — safe in .in()). */
async function withPhotosAndStones(rows: ItemRow[], slug: string): Promise<ApiItem[]> {
  if (rows.length === 0) return []
  const ids = rows.map((r) => r.o_id)
  const admin = createAdminClient()
  const [{ data: photos, error: pErr }, { data: stones, error: sErr }] = await Promise.all([
    admin.from('public_catalog_photos').select('id, item_id, position, is_primary, caption').in('item_id', ids),
    admin
      .from('public_catalog_stones')
      .select('item_id, count, stone_type, cut, carat, is_total_carat, color, clarity, position')
      .in('item_id', ids),
  ])
  if (pErr || sErr) throw new Error(`catalog photos / stones: ${pErr?.message ?? sErr?.message}`)
  const photosBy = new Map<string, PhotoRow[]>()
  for (const p of photos ?? []) {
    if (!p.id || !p.item_id) continue
    const list = photosBy.get(p.item_id) ?? []
    list.push({ id: p.id, position: p.position ?? 0, is_primary: p.is_primary === true, caption: p.caption })
    photosBy.set(p.item_id, list)
  }
  const stonesBy = new Map<string, StoneRow[]>()
  for (const s of stones ?? []) {
    if (!s.item_id) continue
    const list = stonesBy.get(s.item_id) ?? []
    list.push({
      count: s.count ?? 0,
      stone_type: s.stone_type,
      cut: s.cut,
      carat: s.carat,
      is_total_carat: s.is_total_carat === true,
      color: s.color,
      clarity: s.clarity,
      position: s.position ?? 0,
    })
    stonesBy.set(s.item_id, list)
  }
  const imgBase = `${appBaseUrl()}/s/${slug}`
  return rows.map((r) => shapeItem(r, photosBy.get(r.o_id) ?? [], stonesBy.get(r.o_id) ?? [], imgBase))
}

export async function loadItemsForApi(
  tenantId: string,
  siteId: string,
  slug: string,
  query: ItemsQuery,
): Promise<{ ok: true; items: ApiItem[]; nextCursor: string | null } | { ok: false; field: 'cursor' }> {
  const after = query.cursor ? decodeCursor(query.cursor) : null
  if (query.cursor && !after) return { ok: false, field: 'cursor' }
  // One more than the page: whether there is a next one.
  const rows = await itemsPage(tenantId, siteId, { query, after, limit: query.limit + 1 })
  const page = rows.slice(0, query.limit)
  const last = page[page.length - 1]
  const nextCursor = rows.length > query.limit && last ? encodeCursor({ at: last.o_changed_at, sku: last.o_sku }) : null
  return { ok: true, items: await withPhotosAndStones(page, slug), nextCursor }
}

/**
 * The piece, or its sold / reserved stub, or null (404): never public, or
 * outside the calling site's set (patches/0259).
 */
export async function loadItemForApi(tenantId: string, siteId: string, slug: string, sku: string) {
  const rows = await itemsPage(tenantId, siteId, { sku, limit: 1 })
  if (rows[0]) return (await withPhotosAndStones(rows, slug))[0]
  const args: SoldItemArgs = { p_site_id: siteId, p_tenant_id: tenantId, p_sku: sku }
  const { data, error } = await createAdminClient().rpc('storefront_sold_item', args)
  if (error) throw new Error(`storefront_sold_item: ${error.message}`)
  const row = data?.[0]
  if (!row?.o_sku || !row.o_category) return null
  return shapeUnavailable({
    sku: row.o_sku,
    description: row.o_description ?? '',
    category: row.o_category,
    metal: row.o_metal,
    karat: row.o_karat,
    sold: row.o_sold === true,
  })
}

/**
 * The shopper's view of one of THIS SITE's orders (Sol's own order page's
 * data). An order of Sol's store, a live sale or another site = null (404).
 */
export async function loadOrderForApi(tenantId: string, siteId: string, token: string) {
  const order = await loadOrderByToken(tenantId, token)
  if (!order || !isSiteOrder(order, siteId)) return null
  const [zelle, tenant] = await Promise.all([
    order.zellePayable ? loadShopZelle(tenantId) : Promise.resolve(null),
    publicTenantRow(tenantId),
  ])
  // Line photos go through the order's own photo route (viewable with the
  // token, also once the piece is sold): /s/<slug>/order/<token>/img/<photo>.
  const orderUrl = tenant?.public_slug ? `${appBaseUrl()}${orderStatusPath(tenant.public_slug, token)}` : null
  return shapeOrder(order, zelle, orderUrl)
}
