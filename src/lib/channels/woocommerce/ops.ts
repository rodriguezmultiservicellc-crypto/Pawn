/**
 * WooCommerce calls beyond one product (rule 73, patches/0283): checking a
 * site, Sol's webhooks on it, reading its products and orders. Each takes a
 * WooCall (http-server.ts) so tests pass a fake; the sorting and comparing
 * are pure.
 */

import type { Drift, LinkSkip } from '../shopify/ops'
import type { WooImportRow } from '../import'
import { WOO_WEBHOOK_NAME_PREFIX, WOO_WEBHOOK_TOPICS, type WooCall, type WooResponse } from './config'

export type WooResult<T> = { ok: true; data: T } | { ok: false; error: string; retryable: boolean }

const failOf = (r: Extract<WooResponse, { ok: false }>): { ok: false; error: string; retryable: boolean } => ({
  ok: false,
  error: r.error,
  retryable: r.retryable,
})

// ── Is this site usable? ────────────────────────────────────────────────

export type SiteCheck = { currency: string }

/**
 * What Test connection checks, in order, each failure in its own words:
 * the API answers (`api_not_found`: WordPress permalinks are "Plain" or the
 * REST API / WooCommerce is off), the keys are right (`bad_keys`), the store
 * sells in US dollars (`currency_not_usd`: every order would wait in Needs
 * attention), and the key may WRITE (`read_only_key`) — an empty batch
 * changes nothing and needs write permission.
 */
export async function checkSite(call: WooCall): Promise<WooResult<SiteCheck>> {
  const read = await call('GET', '/products', { query: { per_page: 1, _fields: 'id' } })
  if (!read.ok) {
    if (read.status === 404 || read.error === 'rest_no_route' || read.error === 'not_json') return { ok: false, error: 'api_not_found', retryable: false }
    if (read.status === 401 || read.status === 403) return { ok: false, error: 'bad_keys', retryable: false }
    return failOf(read)
  }
  const cur = await call('GET', '/data/currencies/current')
  if (!cur.ok) return failOf(cur)
  const code = String((cur.json as { code?: unknown } | null)?.code ?? '').toUpperCase()
  if (code !== 'USD') return { ok: false, error: 'currency_not_usd', retryable: false }
  const write = await call('POST', '/products/batch', { body: { create: [], update: [], delete: [] } })
  if (!write.ok) {
    if (write.status === 401 || write.status === 403) return { ok: false, error: 'read_only_key', retryable: false }
    return failOf(write)
  }
  return { ok: true, data: { currency: code } }
}

// ── Sol's webhooks on the site ─────────────────────────────────────────

type WooWebhook = { id?: unknown; topic?: unknown; delivery_url?: unknown; status?: unknown }

export type WooWebhookReport = { created: string[]; present: string[]; reactivated: string[]; failed: Array<{ topic: string; error: string }> }

async function listOurs(call: WooCall, deliveryUrl: string): Promise<WooResult<Array<{ id: number; topic: string; status: string }>>> {
  const out: Array<{ id: number; topic: string; status: string }> = []
  for (let page = 1; page <= 20; page++) {
    const r = await call('GET', '/webhooks', { query: { per_page: 100, page } })
    if (!r.ok) return failOf(r)
    const list = Array.isArray(r.json) ? (r.json as WooWebhook[]) : []
    for (const w of list) {
      if (w.delivery_url === deliveryUrl && typeof w.id === 'number' && typeof w.topic === 'string') {
        out.push({ id: w.id, topic: w.topic, status: typeof w.status === 'string' ? w.status : '' })
      }
    }
    if (list.length < 100 || (r.totalPages !== null && page >= r.totalPages)) break
  }
  return { ok: true, data: out }
}

/**
 * Every topic Sol needs, delivered to THIS channel's address and signed with
 * `secret`. A webhook WooCommerce switched off (after failed deliveries) is
 * switched on again; a missing one is made; a duplicate is deleted. The
 * secret is set on every one Sol keeps (it is never readable back, so a new
 * secret after a reconnect reaches them all).
 */
export async function ensureWooWebhooks(call: WooCall, deliveryUrl: string, secret: string): Promise<WooResult<WooWebhookReport>> {
  const ours = await listOurs(call, deliveryUrl)
  if (!ours.ok) return ours
  const report: WooWebhookReport = { created: [], present: [], reactivated: [], failed: [] }
  for (const topic of WOO_WEBHOOK_TOPICS) {
    const mine = ours.data.filter((w) => w.topic === topic).sort((a, b) => a.id - b.id)
    for (const extra of mine.slice(1)) await call('DELETE', `/webhooks/${extra.id}`, { query: { force: true } })
    const keep = mine[0]
    if (keep) {
      const r = await call('PUT', `/webhooks/${keep.id}`, { body: { status: 'active', secret } })
      if (!r.ok) report.failed.push({ topic, error: r.error })
      else if (keep.status !== 'active') report.reactivated.push(topic)
      else report.present.push(topic)
      continue
    }
    const r = await call('POST', '/webhooks', {
      body: { name: `${WOO_WEBHOOK_NAME_PREFIX}: ${topic}`, topic, delivery_url: deliveryUrl, secret, status: 'active' },
    })
    if (r.ok) report.created.push(topic)
    else report.failed.push({ topic, error: r.error })
  }
  return { ok: true, data: report }
}

/** Disconnect: Sol's webhooks off the site. Answers how many were removed. */
export async function deleteWooWebhooks(call: WooCall, deliveryUrl: string): Promise<number> {
  const ours = await listOurs(call, deliveryUrl)
  if (!ours.ok) return 0
  let n = 0
  for (const w of ours.data) {
    const r = await call('DELETE', `/webhooks/${w.id}`, { query: { force: true } })
    if (r.ok || r.notFound) n++
  }
  return n
}

/** Disconnect: every product Sol kept set to 0 (100 per batch). Answers how many were set. */
export async function zeroWooStock(call: WooCall, productIds: readonly string[]): Promise<number> {
  let n = 0
  for (let i = 0; i < productIds.length; i += 100) {
    const update = productIds.slice(i, i + 100).map((id) => ({ id: Number(id), manage_stock: true, stock_quantity: 0 }))
    const r = await call('POST', '/products/batch', { body: { update } })
    if (!r.ok) continue
    const done = (r.json as { update?: Array<{ id?: unknown; error?: unknown }> } | null)?.update ?? []
    n += done.filter((x) => typeof x?.id === 'number' && x.id > 0 && !x.error).length
  }
  return n
}

// ── Products: link by SKU, nightly check ─────────────────────────────────

export type WooProductRow = {
  id: number
  name: string
  type: string
  status: string
  sku: string
  regularPrice: string
  manageStock: boolean
  stock: number | null
}

const PRODUCT_FIELDS = 'id,name,type,status,sku,regular_price,manage_stock,stock_quantity'

function rowOf(p: Record<string, unknown>): WooProductRow | null {
  if (typeof p.id !== 'number') return null
  return {
    id: p.id,
    name: typeof p.name === 'string' ? p.name : '',
    type: typeof p.type === 'string' ? p.type : '',
    status: typeof p.status === 'string' ? p.status : '',
    sku: typeof p.sku === 'string' ? p.sku.trim() : '',
    regularPrice: typeof p.regular_price === 'string' ? p.regular_price : '',
    manageStock: p.manage_stock === true,
    stock: typeof p.stock_quantity === 'number' && Number.isInteger(p.stock_quantity) ? p.stock_quantity : null,
  }
}

export const LINK_PAGES_MAX = 50

/** Every product on the site (100 a page, at most LINK_PAGES_MAX pages per run). */
export async function allWooProducts(call: WooCall): Promise<WooResult<{ rows: WooProductRow[]; complete: boolean }>> {
  const rows: WooProductRow[] = []
  for (let page = 1; page <= LINK_PAGES_MAX; page++) {
    const r = await call('GET', '/products', { query: { per_page: 100, page, status: 'any', orderby: 'id', order: 'asc', _fields: PRODUCT_FIELDS } })
    if (!r.ok) return failOf(r)
    const list = Array.isArray(r.json) ? (r.json as Array<Record<string, unknown>>) : []
    for (const p of list) {
      const row = rowOf(p)
      if (row) rows.push(row)
    }
    const last = list.length < 100 || (r.totalPages !== null && page >= r.totalPages)
    if (last) return { ok: true, data: { rows, complete: true } }
  }
  return { ok: true, data: { rows, complete: false } }
}

/** The products whose ids are given (for the nightly check), 100 at a time. */
export async function wooProductsById(call: WooCall, ids: readonly string[]): Promise<WooResult<Map<string, WooProductRow>>> {
  const out = new Map<string, WooProductRow>()
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100)
    const r = await call('GET', '/products', { query: { include: part.join(','), per_page: 100, status: 'any', _fields: PRODUCT_FIELDS } })
    if (!r.ok) return failOf(r)
    for (const p of Array.isArray(r.json) ? (r.json as Array<Record<string, unknown>>) : []) {
      const row = rowOf(p)
      if (row) out.set(String(row.id), row)
    }
  }
  return { ok: true, data: out }
}

// ── Import products (src/lib/channels/import.ts) ─────────────────────────
// WooCommerce REST v3 product properties: id, name, type, status, sku, price,
// regular_price, manage_stock, stock_quantity, stock_status (instock |
// outofstock | onbackorder), description / short_description (HTML),
// images[] { id, src, name, alt }.

const IMPORT_FIELDS = 'id,name,type,status,sku,price,regular_price,manage_stock,stock_quantity,stock_status,description,short_description,images'

export function wooImportRowOf(p: Record<string, unknown>): WooImportRow | null {
  const base = rowOf(p)
  if (!base) return null
  const images = Array.isArray(p.images)
    ? (p.images as Array<{ src?: unknown } | null>).map((i) => (typeof i?.src === 'string' ? i.src : '')).filter(Boolean)
    : []
  return {
    id: base.id,
    name: base.name,
    type: base.type,
    status: base.status,
    sku: base.sku,
    regularPrice: base.regularPrice,
    price: typeof p.price === 'string' ? p.price : '',
    manageStock: base.manageStock,
    stock: base.stock,
    stockStatus: typeof p.stock_status === 'string' ? p.stock_status : '',
    description: typeof p.description === 'string' ? p.description : '',
    shortDescription: typeof p.short_description === 'string' ? p.short_description : '',
    images,
  }
}

/** Every PUBLISHED product of the site for the import preview (100 a page, at most LINK_PAGES_MAX pages). */
export async function allWooImportProducts(call: WooCall): Promise<WooResult<{ rows: WooImportRow[]; complete: boolean }>> {
  const rows: WooImportRow[] = []
  for (let page = 1; page <= LINK_PAGES_MAX; page++) {
    const r = await call('GET', '/products', { query: { per_page: 100, page, status: 'publish', orderby: 'id', order: 'asc', _fields: IMPORT_FIELDS } })
    if (!r.ok) return failOf(r)
    const list = Array.isArray(r.json) ? (r.json as Array<Record<string, unknown>>) : []
    for (const p of list) {
      const row = wooImportRowOf(p)
      if (row) rows.push(row)
    }
    if (list.length < 100 || (r.totalPages !== null && page >= r.totalPages)) return { ok: true, data: { rows, complete: true } }
  }
  return { ok: true, data: { rows, complete: false } }
}

/** The picked products read again (any status, so a product unpublished since is reported, not imported). */
export async function wooImportProductsById(call: WooCall, ids: readonly string[]): Promise<WooResult<WooImportRow[]>> {
  const out: WooImportRow[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100)
    const r = await call('GET', '/products', { query: { include: part.join(','), per_page: 100, status: 'any', _fields: IMPORT_FIELDS } })
    if (!r.ok) return failOf(r)
    for (const p of Array.isArray(r.json) ? (r.json as Array<Record<string, unknown>>) : []) {
      const row = wooImportRowOf(p)
      if (row) out.push(row)
    }
  }
  return { ok: true, data: out }
}

export type WooLinkCandidate ={ sku: string; product_id: string; variant_id: string; inventory_item_id: string; quantity: number }

/**
 * Which site products MAY be linked to Sol pieces: a SIMPLE product with a
 * SKU no other product on the site uses. Never guessed (same reasons as
 * Shopify's `sortVariants`). Pure.
 */
export function sortWooProducts(rows: readonly WooProductRow[]): { candidates: WooLinkCandidate[]; skipped: LinkSkip[] } {
  const bySku = new Map<string, number>()
  for (const r of rows) if (r.sku) bySku.set(r.sku, (bySku.get(r.sku) ?? 0) + 1)
  const candidates: WooLinkCandidate[] = []
  const skipped: LinkSkip[] = []
  for (const r of rows) {
    if (r.status === 'trash') continue
    if (!r.sku) {
      skipped.push({ title: r.name, sku: null, why: 'no_sku' })
      continue
    }
    if (r.type !== 'simple') {
      skipped.push({ title: r.name, sku: r.sku, why: 'several_variants' })
      continue
    }
    if ((bySku.get(r.sku) ?? 0) > 1) {
      skipped.push({ title: r.name, sku: r.sku, why: 'duplicate_sku' })
      continue
    }
    const id = String(r.id)
    candidates.push({ sku: r.sku, product_id: id, variant_id: id, inventory_item_id: id, quantity: r.manageStock && r.stock !== null ? r.stock : -1 })
  }
  return { candidates, skipped }
}

export type WooListingForCheck = { listingId: string; sku: string; productId: string; pushedQuantity: number | null; wantQuantity: number; price: string }

function samePrice(a: string, b: string): boolean {
  const x = Number(a)
  const y = Number(b)
  return Number.isFinite(x) && Number.isFinite(y) && Math.round(x * 100) === Math.round(y * 100)
}

/**
 * Sol vs the site for each live listing (the Drift shape Shopify's check
 * uses; its `shopify` field holds the CHANNEL's value). Pure.
 */
export function compareWooListings(listings: readonly WooListingForCheck[], products: ReadonlyMap<string, WooProductRow>): Drift[] {
  const out: Drift[] = []
  for (const l of listings) {
    const p = products.get(l.productId)
    if (!p || p.status === 'trash') {
      out.push({ listingId: l.listingId, sku: l.sku, kind: 'missing' })
      continue
    }
    if (l.wantQuantity > 0 && p.status !== 'publish') out.push({ listingId: l.listingId, sku: l.sku, kind: 'not_active', status: p.status })
    if (p.sku !== l.sku) out.push({ listingId: l.listingId, sku: l.sku, kind: 'sku', shopify: p.sku || null })
    if (!samePrice(p.regularPrice, l.price)) out.push({ listingId: l.listingId, sku: l.sku, kind: 'price', shopify: p.regularPrice })
    const have = p.manageStock ? p.stock : null
    if (have !== l.wantQuantity) out.push({ listingId: l.listingId, sku: l.sku, kind: 'quantity', shopify: have, sol: l.wantQuantity })
  }
  return out
}

// ── Orders: the poll ─────────────────────────────────────────────────────

export const POLL_PAGE = 50
export const POLL_PAGES_MAX = 20

/**
 * Orders modified after `afterIso` (UTC) — `modified_after` + `dates_are_gmt`
 * (WooCommerce's orders controller). Sorted by creation date (`orderby=date`
 * is certain; sorting by modified is not documented for orders). `complete`
 * = every page was read; the poll moves its watermark only then.
 */
export async function ordersModifiedSince(call: WooCall, afterIso: string): Promise<WooResult<{ orders: Array<Record<string, unknown>>; complete: boolean }>> {
  const orders: Array<Record<string, unknown>> = []
  for (let page = 1; page <= POLL_PAGES_MAX; page++) {
    const r = await call('GET', '/orders', {
      query: { modified_after: afterIso, dates_are_gmt: true, orderby: 'date', order: 'asc', per_page: POLL_PAGE, page },
    })
    if (!r.ok) return failOf(r)
    const list = Array.isArray(r.json) ? (r.json as Array<Record<string, unknown>>) : []
    orders.push(...list)
    if (list.length < POLL_PAGE || (r.totalPages !== null && page >= r.totalPages)) return { ok: true, data: { orders, complete: true } }
  }
  return { ok: true, data: { orders, complete: false } }
}
