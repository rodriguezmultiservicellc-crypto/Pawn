/**
 * The WooCommerce adapter (rule 73, patches/0283): the ONE `ChannelAdapter`
 * that talks to a WooCommerce site, through REST API v3.
 *
 * One Sol piece = one SIMPLE WooCommerce product: SKU = Sol's SKU, stock
 * managed by WooCommerce (manage_stock, stock_quantity 1 / 0, no backorders),
 * status publish. Its id is all three RemoteIds (a simple product holds its
 * own stock). Two meta fields mark it: `_sol_jewelry_suite` = "1" (Sol made
 * it — a create that timed out and is tried again adopts it instead of
 * failing on the SKU) and `_sol_images` (which photos were sent — they are
 * sent again only when they change, WooCommerce downloads every one).
 *
 * The count: WooCommerce has no compare-and-swap, so it is read first.
 * - the site's count is what Sol sent last (or Sol never sent one): write;
 * - it differs (an order came in there, or someone changed it): already
 *   right = done; Sol wants LESS = write; Sol wants MORE than the site has =
 *   NOT written (the order is on its way to Sol) — tried again, then the
 *   listing errors. Same rule as Shopify (`decideQuantity`, tested).
 * A sale between the read and the write is the window rule 73 already names.
 *
 * End = status draft (never deleted). A product gone on the site = created
 * again on the next upsert.
 *
 * Nothing here touches the database or the Vault: `deps.call` gives a
 * WooCall for the channel (http-server.ts with the keys from the Vault).
 */

import type { AdapterResult, ChannelAdapter, ChannelConnection, ChannelProduct, RemoteIds, WebhookInput } from '../types'
import { descriptionHtml, imagesKey } from '../product'
import type { WooCall, WooResponse } from './config'
import { parseWooWebhook, verifyWooWebhook } from './webhook'

export const SOL_MARK_KEY = '_sol_jewelry_suite'
export const SOL_IMAGES_META = '_sol_images'

export type WooAdapterDeps = {
  /** A WooCall for the channel; null = its keys are gone (connect again). */
  call: (conn: ChannelConnection) => Promise<WooCall | null>
}

/** The site downloads photos by address: "<id>.jpg?w=1600" names a JPEG it accepts. */
export function wooImageSrc(url: string): string {
  return /\/img\/[0-9a-f-]{36}$/i.test(url) ? `${url}.jpg?w=1600` : url
}

type WooProduct = {
  id?: unknown
  status?: unknown
  sku?: unknown
  manage_stock?: unknown
  stock_quantity?: unknown
  meta_data?: Array<{ key?: unknown; value?: unknown }> | null
}

const fail = (error: string, retryable: boolean): { ok: false; error: string; retryable: boolean } => ({
  ok: false,
  error: error.slice(0, 500),
  retryable,
})

function failOf(r: Extract<WooResponse, { ok: false }>) {
  return fail(r.error, r.retryable)
}

function idOf(v: unknown): string | null {
  if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) return String(v)
  if (typeof v === 'string' && /^\d{1,20}$/.test(v)) return v
  return null
}

function meta(p: WooProduct, key: string): string | null {
  const m = (p.meta_data ?? []).find((x) => x?.key === key)
  return m && (typeof m.value === 'string' || typeof m.value === 'number') ? String(m.value) : null
}

function stockOf(p: WooProduct): number | null {
  if (p.manage_stock !== true) return null
  return typeof p.stock_quantity === 'number' && Number.isInteger(p.stock_quantity) ? p.stock_quantity : null
}

export type QuantityDecision = { write: true } | { write: false } | { conflict: number }

/**
 * Whether to write `want` when the site holds `current` and Sol sent
 * `lastSent` last (null = never / unknown). Mirrors Shopify's compare-and-swap.
 */
export function decideQuantity(want: number, current: number | null, lastSent: number | null): QuantityDecision {
  if (current === null) return { write: true }
  if (current === want) return { write: false }
  if (lastSent === null || current === lastSent) return { write: true }
  if (want > current) return { conflict: current }
  return { write: true }
}

export function productBody(p: ChannelProduct, quantity: number | null, withImages: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: p.title,
    type: 'simple',
    status: 'publish',
    catalog_visibility: 'visible',
    sku: p.sku,
    regular_price: p.price,
    description: descriptionHtml(p.description),
    meta_data: [
      { key: SOL_MARK_KEY, value: '1' },
      ...(withImages ? [{ key: SOL_IMAGES_META, value: imagesKey(p.imageUrls) }] : []),
    ],
  }
  if (quantity !== null) {
    body.manage_stock = true
    body.stock_quantity = quantity
    body.backorders = 'no'
  }
  if (withImages) body.images = p.imageUrls.map((u) => ({ src: wooImageSrc(u), alt: p.title.slice(0, 200) }))
  return body
}

const idsOf = (id: string): RemoteIds => ({ productId: id, variantId: id, inventoryItemId: id })

export class WooCommerceAdapter implements ChannelAdapter {
  readonly kind = 'woocommerce' as const

  constructor(private readonly deps: WooAdapterDeps) {}

  private async caller(conn: ChannelConnection): Promise<WooCall | AdapterResult<never>> {
    if (!conn.shopDomain) return fail('no_site', false)
    try {
      const c = await this.deps.call(conn)
      return c ?? fail('not_connected', false)
    } catch {
      return fail('keys_read_failed', true)
    }
  }

  private async read(call: WooCall, id: string): Promise<{ ok: true; product: WooProduct | null } | { ok: false; error: string; retryable: boolean }> {
    const r = await call('GET', `/products/${id}`)
    if (!r.ok) return r.notFound ? { ok: true, product: null } : failOf(r)
    const p = r.json as WooProduct | null
    // A product in the trash is still readable: it is put back below.
    return { ok: true, product: p && typeof p === 'object' ? p : null }
  }

  private async create(call: WooCall, p: ChannelProduct, quantity: number): Promise<AdapterResult<RemoteIds>> {
    const r = await call('POST', '/products', { body: productBody(p, quantity, true) })
    if (r.ok) {
      const id = idOf((r.json as WooProduct | null)?.id)
      return id ? { ok: true, value: idsOf(id) } : fail('no_product', false)
    }
    if (r.error === 'product_invalid_sku' || /sku/i.test(r.error)) {
      // The SKU is on the site already. Sol's own product (a create whose answer
      // was lost) is adopted; anything else is the shop's — Link by SKU decides.
      const found = await call('GET', '/products', { query: { sku: p.sku, status: 'any', per_page: 2 } })
      if (!found.ok) return failOf(found)
      const list = Array.isArray(found.json) ? (found.json as WooProduct[]) : []
      const mine = list.length === 1 && meta(list[0], SOL_MARK_KEY) === '1' ? idOf(list[0].id) : null
      if (!mine) return fail('sku_taken_on_channel', false)
      return this.update(call, mine, list[0], p, quantity, null)
    }
    return failOf(r)
  }

  private async update(
    call: WooCall,
    id: string,
    cur: WooProduct,
    p: ChannelProduct,
    quantity: number,
    lastSent: number | null,
  ): Promise<AdapterResult<RemoteIds>> {
    const decision = decideQuantity(quantity, stockOf(cur), lastSent)
    const withImages = meta(cur, SOL_IMAGES_META) !== imagesKey(p.imageUrls)
    const body = productBody(p, 'conflict' in decision || !decision.write ? null : quantity, withImages)
    if (!('conflict' in decision) && !decision.write) {
      // The count is right; keep stock managed (a site edit may have turned it off).
      body.manage_stock = true
      body.backorders = 'no'
    }
    const r = await call('PUT', `/products/${id}`, { body })
    if (!r.ok) return r.notFound ? fail('product_gone', true) : failOf(r)
    if ('conflict' in decision) return fail(`channel_count_lower:${decision.conflict}`, true)
    return { ok: true, value: idsOf(id) }
  }

  async upsertProduct(
    conn: ChannelConnection,
    remote: RemoteIds,
    p: ChannelProduct,
    quantity: number,
    lastSent: number | null,
  ): Promise<AdapterResult<RemoteIds>> {
    const call = await this.caller(conn)
    if (typeof call !== 'function') return call
    if (!remote.productId) return this.create(call, p, quantity)
    const read = await this.read(call, remote.productId)
    if (!read.ok) return read
    // Deleted on the site (the webhook may not have come): make it again.
    if (!read.product) return this.create(call, p, quantity)
    return this.update(call, remote.productId, read.product, p, quantity, lastSent)
  }

  async setQuantity(conn: ChannelConnection, remote: RemoteIds, quantity: number, lastSent: number | null): Promise<AdapterResult<void>> {
    const call = await this.caller(conn)
    if (typeof call !== 'function') return call
    if (!remote.productId) return fail('not_created', false)
    const read = await this.read(call, remote.productId)
    if (!read.ok) return read
    if (!read.product) return fail('product_gone', false)
    const d = decideQuantity(quantity, stockOf(read.product), lastSent)
    if ('conflict' in d) return fail(`channel_count_lower:${d.conflict}`, true)
    if (!d.write) return { ok: true, value: undefined }
    const r = await call('PUT', `/products/${remote.productId}`, {
      body: { manage_stock: true, stock_quantity: quantity, backorders: 'no' },
    })
    if (!r.ok) return r.notFound ? fail('product_gone', false) : failOf(r)
    return { ok: true, value: undefined }
  }

  async endListing(conn: ChannelConnection, remote: RemoteIds): Promise<AdapterResult<void>> {
    if (!remote.productId) return { ok: true, value: undefined }
    const call = await this.caller(conn)
    if (typeof call !== 'function') return call
    const r = await call('PUT', `/products/${remote.productId}`, { body: { status: 'draft' } })
    // Already gone on the site: nothing left to take off.
    if (!r.ok) return r.notFound ? { ok: true, value: undefined } : failOf(r)
    return { ok: true, value: undefined }
  }

  verifyWebhook(input: WebhookInput, secret: string): boolean {
    return verifyWooWebhook(input, secret)
  }

  parseWebhook(input: WebhookInput) {
    return parseWooWebhook(input)
  }
}
