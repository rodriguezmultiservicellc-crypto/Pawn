/**
 * "Import products" from a connected Shopify / WooCommerce store (rule 73;
 * Eddy, 2026-12-16): the store's EXISTING products become Sol pieces, photos
 * included, and are then linked so Sol is the master. Pure — every rule of
 * what is offered, what is skipped and how many pieces / which SKUs a
 * product becomes lives here (import.test.ts); the reads and writes are
 * import-server.ts.
 *
 * Eddy's decisions:
 *   1. A product with stock N > 1 becomes N Sol pieces (one row per physical
 *      piece). Only the FIRST piece is linked to the channel product — grouping
 *      several pieces under one channel product is still undecided, so a
 *      grouped count is never pushed. After the link Sol sends quantity 1 for
 *      that product (Sol is the master); the others sell at the counter.
 *   2. The person picks from a preview (every importable product ticked).
 *
 * Never offered: a product already linked on this channel, one already
 * imported, one whose SKU is a live Sol piece (that is Link by SKU's job),
 * several variants / not a simple product (v1), not on sale on the channel,
 * out of stock (importing it would make Sol push 1), no price, not stocked
 * at Sol's location (Shopify), more than MAX_PIECES_PER_PRODUCT pieces.
 */

import { centsText, toCents } from './money'
import type { ChannelKind } from './types'

/** Photos copied per product (the same cap as supplier pictures). */
export const IMPORT_PHOTOS_MAX = 6
/** One product never becomes more pieces than this in one import. */
export const MAX_PIECES_PER_PRODUCT = 50
/** One import run never creates more pieces than this. */
export const MAX_PIECES_PER_RUN = 200
/** inventory_items.description (the schema's cap). */
export const IMPORT_TITLE_MAX = 500
/** inventory_items.online_description (the schema's cap). */
export const IMPORT_TEXT_MAX = 5000
/** A channel SKU longer than this is not kept (Sol makes its own). */
export const IMPORT_SKU_MAX = 100

/** One channel product, the same shape whatever the channel. */
export type ImportCandidate = {
  remoteProductId: string
  /** WooCommerce: the product id again (rule 73: all three remote ids). */
  remoteVariantId: string
  remoteInventoryItemId: string
  title: string
  sku: string | null
  /** Decimal string ("1250.00"), null = no usable price. */
  price: string | null
  /** Pieces on hand at the channel; null = the channel does not count them. */
  quantity: number | null
  /** WooCommerce without "manage stock": treated as 1 and flagged. */
  quantityUnknown: boolean
  /** Plain text (HTML stripped), ≤ IMPORT_TEXT_MAX. */
  description: string
  /** https, deduplicated, ≤ IMPORT_PHOTOS_MAX. Host checks come later. */
  imageUrls: string[]
  /** For the skip reasons. */
  active: boolean
  singleVariant: boolean
  /** Shopify: stocked at Sol's location. WooCommerce: always true. */
  atLocation: boolean
}

export type ImportSkipReason =
  | 'already_linked'
  | 'already_imported'
  | 'not_active'
  | 'several_variants'
  | 'not_simple'
  | 'not_at_location'
  | 'sku_in_sol'
  | 'out_of_stock'
  | 'no_price'
  | 'too_many_pieces'

export type ImportSkip = { remoteProductId: string; title: string; sku: string | null; why: ImportSkipReason }

export type ImportOffer = ImportCandidate & {
  /** How many Sol pieces it becomes. */
  pieces: number
}

// ── Text ────────────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8}|#39);/gi, (m, code: string) => {
    const c = code.toLowerCase()
    if (c in ENTITIES) return ENTITIES[c]
    let n = NaN
    if (c.startsWith('#x')) n = parseInt(c.slice(2), 16)
    else if (c.startsWith('#')) n = parseInt(c.slice(1), 10)
    if (Number.isFinite(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)) return String.fromCodePoint(n)
    return m
  })
}

/** HTML → plain text: blocks become line breaks, tags go, entities decoded, spaces tidied. */
export function plainText(html: string | null | undefined, max = IMPORT_TEXT_MAX): string {
  if (!html) return ''
  const s = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|ul|ol)\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<[^>]*>/g, ' ')
  const text = decodeEntities(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) =>
      l
        .replace(/[ \t\u00a0]+/g, ' ')
        .replace(/ ([.,;:!?])/g, '$1')
        .trim(),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text.length > max ? text.slice(0, max).trimEnd() : text
}

/** A channel price → "1250.00", or null when it is not a positive amount in cents. */
export function importPrice(v: unknown): string | null {
  const c = toCents(v)
  return c !== null && c > 0 ? centsText(c) : null
}

function cleanUrls(urls: ReadonlyArray<string | null | undefined>): string[] {
  const out: string[] = []
  for (const u of urls) {
    if (typeof u !== 'string') continue
    const t = u.trim()
    if (!/^https:\/\//i.test(t) || t.length > 2000 || out.includes(t)) continue
    out.push(t)
    if (out.length >= IMPORT_PHOTOS_MAX) break
  }
  return out
}

function cleanSku(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim() : ''
  return s ? s : null
}

// ── Shopify ─────────────────────────────────────────────────────────────

/** One product as the import query reads it (shopify/import.ts). */
export type ShopifyImportNode = {
  id: string
  title: string
  description: string | null
  status: string
  variantsCount: { count: number } | null
  media: { nodes: Array<{ image?: { url: string } | null } | null> } | null
  variants: {
    nodes: Array<{
      id: string
      sku: string | null
      price: string
      inventoryItem: { id: string; inventoryLevel: { quantities: Array<{ name: string; quantity: number }> } | null } | null
    }>
  }
}

export function candidateFromShopify(n: ShopifyImportNode): ImportCandidate {
  const variants = n.variants?.nodes ?? []
  const v = variants[0] ?? null
  const count = n.variantsCount?.count ?? variants.length
  const level = v?.inventoryItem?.inventoryLevel ?? null
  const available = level?.quantities.find((q) => q.name === 'available')?.quantity
  return {
    remoteProductId: n.id,
    remoteVariantId: v?.id ?? '',
    remoteInventoryItemId: v?.inventoryItem?.id ?? '',
    title: (n.title ?? '').trim().slice(0, IMPORT_TITLE_MAX),
    sku: cleanSku(v?.sku),
    price: v ? importPrice(v.price) : null,
    quantity: typeof available === 'number' && Number.isInteger(available) ? available : level ? 0 : null,
    quantityUnknown: false,
    description: plainText(n.description),
    imageUrls: cleanUrls((n.media?.nodes ?? []).map((m) => m?.image?.url)),
    active: n.status === 'ACTIVE',
    singleVariant: count === 1 && variants.length === 1,
    atLocation: !!level,
  }
}

// ── WooCommerce ─────────────────────────────────────────────────────────

/** One product as the import read gives it (woocommerce/ops.ts wooImportRowOf). */
export type WooImportRow = {
  id: number
  name: string
  type: string
  status: string
  sku: string
  regularPrice: string
  price: string
  manageStock: boolean
  stock: number | null
  stockStatus: string
  description: string
  shortDescription: string
  images: string[]
}

export function candidateFromWoo(r: WooImportRow): ImportCandidate {
  const id = String(r.id)
  const unknown = !r.manageStock
  // Without "manage stock" the site keeps no count: in stock = 1 (flagged).
  const quantity = r.manageStock ? r.stock : r.stockStatus === 'instock' ? 1 : 0
  return {
    remoteProductId: id,
    remoteVariantId: id,
    remoteInventoryItemId: id,
    title: plainText(r.name, IMPORT_TITLE_MAX).replace(/\n+/g, ' '),
    sku: cleanSku(r.sku),
    // The regular price is what Sol sends back as the price (the adapter).
    price: importPrice(r.regularPrice) ?? importPrice(r.price),
    quantity,
    quantityUnknown: unknown,
    description: plainText(r.description) || plainText(r.shortDescription),
    imageUrls: cleanUrls(r.images),
    active: r.status === 'publish',
    singleVariant: r.type === 'simple',
    atLocation: true,
  }
}

// ── Offered or skipped ──────────────────────────────────────────────────

export type ImportContext = {
  kind: ChannelKind
  /** remote product ids of every listing of this channel. */
  linkedProductIds: ReadonlySet<string>
  /** remote product ids already imported from this channel (import_ref). */
  importedProductIds: ReadonlySet<string>
  /** SKUs of LIVE Sol pieces (not deleted) — those products go through Link by SKU. */
  liveSkus: ReadonlySet<string>
}

/** Pieces a product becomes: its count (1 when the site keeps none). */
export function piecesOf(c: ImportCandidate): number {
  return c.quantity === null ? 0 : c.quantity
}

/** Sorts the channel's products into what may be imported and what may not, with why. Never guesses. */
export function sortImport(cands: readonly ImportCandidate[], ctx: ImportContext): { offered: ImportOffer[]; skipped: ImportSkip[] } {
  const offered: ImportOffer[] = []
  const skipped: ImportSkip[] = []
  const skip = (c: ImportCandidate, why: ImportSkipReason) =>
    skipped.push({ remoteProductId: c.remoteProductId, title: c.title, sku: c.sku, why })
  for (const c of cands) {
    if (!c.remoteProductId) continue
    if (ctx.linkedProductIds.has(c.remoteProductId)) skip(c, 'already_linked')
    else if (ctx.importedProductIds.has(c.remoteProductId)) skip(c, 'already_imported')
    else if (!c.active) skip(c, 'not_active')
    else if (!c.singleVariant) skip(c, ctx.kind === 'woocommerce' ? 'not_simple' : 'several_variants')
    else if (!c.atLocation || !c.remoteVariantId || !c.remoteInventoryItemId) skip(c, 'not_at_location')
    else if (c.sku !== null && ctx.liveSkus.has(c.sku)) skip(c, 'sku_in_sol')
    else if (piecesOf(c) <= 0) skip(c, 'out_of_stock')
    else if (c.price === null) skip(c, 'no_price')
    else if (piecesOf(c) > MAX_PIECES_PER_PRODUCT) skip(c, 'too_many_pieces')
    else offered.push({ ...c, pieces: piecesOf(c) })
  }
  return { offered, skipped }
}

// ── SKUs and the run ────────────────────────────────────────────────────

/**
 * May piece 1 keep the channel's SKU? Only a plain one: ≤ IMPORT_SKU_MAX, no
 * control characters, no `"` or `\` (rule 62: never through `.in()`), and
 * NOT in the shape of Sol's own automatic numbers (INV-000123) — a typed
 * INV- number would collide with a number Sol gives later.
 */
export function usableChannelSku(sku: string | null): sku is string {
  if (!sku || sku.length > IMPORT_SKU_MAX) return false
  if (/[\u0000-\u001f\u007f"\\]/.test(sku)) return false
  return !/^inv-\d+$/i.test(sku)
}

export type PiecePlan = { n: number; /** '' = Sol gives the next number. */ sku: string }
export type ProductPlan = { offer: ImportOffer; pieces: PiecePlan[]; keepsSku: boolean }

export type RunPlan =
  | { ok: true; products: ProductPlan[]; pieceCount: number }
  | { ok: false; error: 'nothing_picked' | 'too_many_pieces_in_run'; pieceCount: number; max: number }

/**
 * The pieces of each picked product. Piece 1 keeps the channel SKU when it
 * is usable, no Sol piece (deleted ones too — the SKU stays unique) has it
 * and no earlier product of this run took it; else Sol numbers it. Pieces
 * 2..N are always numbered by Sol. More than MAX_PIECES_PER_RUN pieces = the
 * whole run is refused (pick fewer), never cut.
 */
export function planImport(offers: readonly ImportOffer[], usedSkus: ReadonlySet<string>): RunPlan {
  const pieceCount = offers.reduce((s, o) => s + o.pieces, 0)
  if (offers.length === 0) return { ok: false, error: 'nothing_picked', pieceCount: 0, max: MAX_PIECES_PER_RUN }
  if (pieceCount > MAX_PIECES_PER_RUN) return { ok: false, error: 'too_many_pieces_in_run', pieceCount, max: MAX_PIECES_PER_RUN }
  const taken = new Set(usedSkus)
  const products: ProductPlan[] = []
  for (const offer of offers) {
    const keepsSku = usableChannelSku(offer.sku) && !taken.has(offer.sku)
    if (keepsSku) taken.add(offer.sku as string)
    const pieces: PiecePlan[] = []
    for (let n = 1; n <= offer.pieces; n++) pieces.push({ n, sku: n === 1 && keepsSku ? (offer.sku as string) : '' })
    products.push({ offer, pieces, keepsSku })
  }
  return { ok: true, products, pieceCount }
}

/** inventory_items.import_ref of one piece (unique per shop + source, patches/0089): `<product id>#<n>`. */
export function importRefOf(remoteProductId: string, n: number): string {
  return `${remoteProductId}#${n}`
}

/** The product id an import_ref was made from (null = not one of ours). */
export function productIdOfImportRef(ref: string | null): string | null {
  if (!ref) return null
  const i = ref.lastIndexOf('#')
  return i > 0 && /^\d+$/.test(ref.slice(i + 1)) ? ref.slice(0, i) : null
}

// ── Picture hosts ───────────────────────────────────────────────────────

/** Shopify product pictures: ONLY Shopify's own CDN, https, no user / port. */
export function shopifyImageAllowed(url: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  return u.hostname.toLowerCase() === 'cdn.shopify.com' ? u.toString() : null
}

/**
 * WooCommerce product pictures: ONLY the connected site's own host or one of
 * its subdomains, https, no user / port. Fetched only through the guarded
 * caller (rule 69 — the address is the shop's).
 */
export function wooImageAllowed(siteUrl: string, url: string): string | null {
  let site: URL
  let u: URL
  try {
    site = new URL(siteUrl)
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  const host = u.hostname.toLowerCase()
  const siteHost = site.hostname.toLowerCase()
  return host === siteHost || host.endsWith(`.${siteHost}`) ? u.toString() : null
}

// ── Picks from the browser ──────────────────────────────────────────────

/** At most this many products per run (MAX_PIECES_PER_RUN is the real cap). */
export const MAX_PRODUCTS_PER_RUN = MAX_PIECES_PER_RUN

/** The product ids the browser sent, shape-checked per channel; null = not a list we take. */
export function cleanPicks(kind: ChannelKind, raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PRODUCTS_PER_RUN) return null
  const re = kind === 'shopify' ? /^gid:\/\/shopify\/Product\/\d{1,20}$/ : /^\d{1,20}$/
  const out: string[] = []
  for (const v of raw) {
    if (typeof v !== 'string' || !re.test(v)) return null
    if (!out.includes(v)) out.push(v)
  }
  return out
}
