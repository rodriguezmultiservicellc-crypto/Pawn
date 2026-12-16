import 'server-only'

/**
 * "Import products" from a connected Shopify / WooCommerce store (rule 73;
 * Eddy, 2026-12-16). The rules are the pure import.ts; this file reads the
 * channel and Sol and writes. Callers check the person FIRST
 * ('integrations.channels'); reads use the service role after that, the
 * pieces are inserted with the PERSON'S OWN client (RLS as on New item).
 *
 * The import never trusts the browser: it reads the picked products from the
 * channel AGAIN, sorts and plans them again, and reports any that changed.
 * Then, per product: N pieces (import_source = the channel, import_ref =
 * `<product id>#<n>`, unique — a second import never doubles a piece), the
 * pictures copied for every piece (Shopify: cdn.shopify.com only; WooCommerce:
 * the connected site's host and its subdomains only, through the guarded
 * caller), piece 1 linked through channel_listings_link (which queues Sol's
 * update; channel_outbox_queue is called again for the same listings — it
 * only moves a waiting row earlier). Sol then sends quantity 1 for the
 * product. A piece the link refuses (the online catalog is off, …) stays in
 * Sol unlinked and is reported. One audit row per run.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { inventoryItemCreateSchema, MAX_PHOTO_BYTES } from '@/lib/validations/inventory'
import { inventoryCategoryOf, inventoryMetalOf } from '@/lib/supplier-catalog/to-inventory'
import { checkedPicture, type RemotePicture } from '@/lib/uploads/remote-pictures'
import { copyRemotePictures, fetchFixedHostPicture } from '@/lib/uploads/remote-pictures-server'
import {
  IMPORT_PHOTOS_MAX,
  MAX_PIECES_PER_RUN,
  candidateFromShopify,
  candidateFromWoo,
  importRefOf,
  planImport,
  productIdOfImportRef,
  shopifyImageAllowed,
  sortImport,
  usableChannelSku,
  wooImageAllowed,
  type ImportCandidate,
  type ImportOffer,
  type ImportSkip,
  type ImportSkipReason,
  type ProductPlan,
} from './import'
import type { ChannelKind } from './types'
import { gqlFor, loadShopifyChannel } from './shopify/connect-server'
import { allImportProducts, importProductsById } from './shopify/ops'
import { loadWooChannel, wooCallFor } from './woocommerce/connect-server'
import { fetchSitePicture } from './woocommerce/http-server'
import { allWooImportProducts, wooImportProductsById } from './woocommerce/ops'

type Admin = ReturnType<typeof createAdminClient>
type Db = SupabaseClient<Database>

const CHANNEL_LABEL: Record<ChannelKind, string> = { shopify: 'Shopify', woocommerce: 'WooCommerce' }

// ── The channel, ready to read ──────────────────────────────────────────

type Source = {
  channelId: string
  readAll: () => Promise<{ ok: true; cands: ImportCandidate[]; complete: boolean } | { ok: false; error: string }>
  readByIds: (ids: string[]) => Promise<{ ok: true; cands: ImportCandidate[] } | { ok: false; error: string }>
  allow: (url: string) => string | null
  fetchPicture: (url: string) => Promise<RemotePicture | null>
}

async function sourceFor(tenantId: string, kind: ChannelKind): Promise<Source | null> {
  if (kind === 'shopify') {
    const row = await loadShopifyChannel(tenantId)
    if (!row?.hasToken || row.status === 'disconnected' || !row.locationRef) return null
    const gql = gqlFor(row)
    const loc = row.locationRef
    return {
      channelId: row.id,
      readAll: async () => {
        const r = await allImportProducts(gql, loc)
        return r.ok ? { ok: true, cands: r.data.nodes.map(candidateFromShopify), complete: r.data.complete } : { ok: false, error: r.error }
      },
      readByIds: async (ids) => {
        const r = await importProductsById(gql, loc, ids)
        return r.ok ? { ok: true, cands: r.data.map(candidateFromShopify) } : { ok: false, error: r.error }
      },
      allow: shopifyImageAllowed,
      // cdn.shopify.com is a host fixed in code: plain fetch, no redirects.
      fetchPicture: (u) => fetchFixedHostPicture(u, 'channel-import'),
    }
  }
  const row = await loadWooChannel(tenantId)
  if (!row || row.status === 'disconnected' || !row.siteUrl) return null
  const call = await wooCallFor(tenantId, row.siteUrl)
  if (!call) return null
  const site = row.siteUrl
  const unavailable = (r: { error: string; retryable: boolean }) => (r.retryable ? 'site_unavailable' : r.error)
  return {
    channelId: row.id,
    readAll: async () => {
      const r = await allWooImportProducts(call)
      return r.ok ? { ok: true, cands: r.data.rows.map(candidateFromWoo), complete: r.data.complete } : { ok: false, error: unavailable(r) }
    },
    readByIds: async (ids) => {
      const r = await wooImportProductsById(call, ids)
      return r.ok ? { ok: true, cands: r.data.map(candidateFromWoo) } : { ok: false, error: unavailable(r) }
    },
    allow: (u) => wooImageAllowed(site, u),
    // The site is the shop's address: ONLY through the guarded caller (rule 69).
    fetchPicture: async (u) => {
      const r = await fetchSitePicture(u, MAX_PHOTO_BYTES)
      return r ? checkedPicture(r.body, r.contentType) : null
    },
  }
}

// ── What Sol already has ────────────────────────────────────────────────

async function pagedColumn(build: (from: number, to: number) => PromiseLike<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>, col: string): Promise<string[]> {
  const out: string[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999)
    if (error) throw new Error(`read ${col}: ${error.message}`)
    for (const r of data ?? []) if (typeof r[col] === 'string') out.push(r[col] as string)
    if (!data || data.length < 1000) break
  }
  return out
}

type SolFacts = { linkedProductIds: Set<string>; importedProductIds: Set<string>; liveSkus: Set<string>; usedSkus: Set<string> }

/** A failed read throws (rule 53: an empty answer here would import twice). */
async function solFacts(admin: Admin, tenantId: string, kind: ChannelKind, channelId: string, skus: readonly string[]): Promise<SolFacts> {
  const linked = await pagedColumn(
    (a, b) =>
      admin
        .from('channel_listings')
        .select('remote_product_id')
        .eq('tenant_id', tenantId)
        .eq('channel_id', channelId)
        .not('remote_product_id', 'is', null)
        .order('id')
        .range(a, b),
    'remote_product_id',
  )
  // Deleted pieces too: their import_ref still blocks a second piece (patches/0089).
  const refs = await pagedColumn(
    (a, b) =>
      admin
        .from('inventory_items')
        .select('import_ref')
        .eq('tenant_id', tenantId)
        .eq('import_source', kind)
        .not('import_ref', 'is', null)
        .order('id')
        .range(a, b),
    'import_ref',
  )
  const liveSkus = new Set<string>()
  const usedSkus = new Set<string>()
  const wanted = [...new Set(skus.filter(Boolean))]
  // `"` and `\` are never sent through .in() (rule 62): one .eq() each.
  const plain = wanted.filter((s) => !/["\\]/.test(s))
  const odd = wanted.filter((s) => /["\\]/.test(s))
  const take = (rows: Array<{ sku: string; deleted_at: string | null }> | null) => {
    for (const r of rows ?? []) {
      usedSkus.add(r.sku)
      if (!r.deleted_at) liveSkus.add(r.sku)
    }
  }
  for (let i = 0; i < plain.length; i += 200) {
    const { data, error } = await admin.from('inventory_items').select('sku, deleted_at').eq('tenant_id', tenantId).in('sku', plain.slice(i, i + 200))
    if (error) throw new Error(`read skus: ${error.message}`)
    take(data)
  }
  for (const s of odd) {
    const { data, error } = await admin.from('inventory_items').select('sku, deleted_at').eq('tenant_id', tenantId).eq('sku', s)
    if (error) throw new Error(`read sku: ${error.message}`)
    take(data)
  }
  return {
    linkedProductIds: new Set(linked),
    importedProductIds: new Set(refs.map(productIdOfImportRef).filter((x): x is string => !!x)),
    liveSkus,
    usedSkus,
  }
}

/** The shop's online catalog shows pieces (the link needs it); null = could not tell. */
async function catalogListed(admin: Admin, tenantId: string): Promise<boolean | null> {
  const { data, error } = await admin.rpc('storefront_tenant_listed', { p_tenant: tenantId })
  return error ? null : data === true
}

// ── Preview ─────────────────────────────────────────────────────────────

export type ImportPreviewItem = {
  remoteProductId: string
  title: string
  sku: string | null
  price: string
  pieces: number
  quantityUnknown: boolean
  /** Piece 1 keeps the channel's SKU (else Sol gives it a number). */
  keepsSku: boolean
  /** First picture Sol may copy (the screen shows it as is). */
  imageUrl: string | null
  photos: number
}

export type ImportPreview = {
  kind: ChannelKind
  offered: ImportPreviewItem[]
  skipped: ImportSkip[]
  /** false = the store has more products than Sol reads at once. */
  complete: boolean
  catalogListed: boolean | null
  maxPiecesPerRun: number
}

export async function previewChannelImport(args: { tenantId: string; kind: ChannelKind }): Promise<{ ok: true; preview: ImportPreview } | { ok: false; error: string }> {
  const src = await sourceFor(args.tenantId, args.kind)
  if (!src) return { ok: false, error: 'not_connected' }
  const read = await src.readAll()
  if (!read.ok) return { ok: false, error: read.error }
  const admin = createAdminClient()
  const facts = await solFacts(admin, args.tenantId, args.kind, src.channelId, read.cands.map((c) => c.sku ?? ''))
  const { offered, skipped } = sortImport(read.cands, { kind: args.kind, ...facts })
  // SKUs as if everything were picked (an earlier product may take a shared SKU).
  const keeps = new Map<string, boolean>()
  const taken = new Set(facts.usedSkus)
  for (const o of offered) {
    const k = usableChannelSku(o.sku) && !taken.has(o.sku)
    if (k) taken.add(o.sku as string)
    keeps.set(o.remoteProductId, k)
  }
  return {
    ok: true,
    preview: {
      kind: args.kind,
      offered: offered.map((o) => {
        const allowed = o.imageUrls.map(src.allow).filter((u): u is string => !!u)
        return {
          remoteProductId: o.remoteProductId,
          title: o.title,
          sku: o.sku,
          price: o.price as string,
          pieces: o.pieces,
          quantityUnknown: o.quantityUnknown,
          keepsSku: keeps.get(o.remoteProductId) ?? false,
          imageUrl: allowed[0] ?? null,
          photos: allowed.length,
        }
      }),
      skipped,
      complete: read.complete,
      catalogListed: await catalogListed(admin, args.tenantId),
      maxPiecesPerRun: MAX_PIECES_PER_RUN,
    },
  }
}

// ── Import ──────────────────────────────────────────────────────────────

export type ImportUnlinkedWhy = 'not_for_sale' | 'taken' | 'not_found' | 'link_failed'

export type ImportedProduct = {
  remoteProductId: string
  title: string
  pieces: Array<{ id: string; sku: string }>
  keptSku: boolean
  linked: boolean
  unlinkedWhy: ImportUnlinkedWhy | null
  /** The channel count before the link (null = not counted); Sol now sends 1. */
  channelQuantity: number | null
  photosSaved: number
}

export type ImportReport = {
  kind: ChannelKind
  created: ImportedProduct[]
  /** Picked, but changed on the channel (or in Sol) since the preview: not imported. */
  changed: Array<{ remoteProductId: string; title: string; why: ImportSkipReason | 'gone' }>
  failed: Array<{ remoteProductId: string; title: string; why: 'invalid' | 'conflict' | 'insert_failed' }>
  pieceCount: number
  linkedCount: number
  /** Every created piece: the channel gives no cost, so each is 0 until filled in. */
  costToFill: number
  photos: { saved: number; refused: number; failed: number }
}

export type ImportResult =
  | { ok: true; report: ImportReport }
  | { ok: false; error: string; pieceCount?: number; max?: number }

/** The fields of one piece, checked by the same schema as Inventory > New item. */
function pieceFields(offer: ImportOffer, kind: ChannelKind, today: string) {
  const metal = inventoryMetalOf(offer.title)
  const label = CHANNEL_LABEL[kind]
  const plainId = offer.remoteProductId.replace(/^gid:\/\/shopify\/Product\//, '')
  return inventoryItemCreateSchema.safeParse({
    description: offer.title || offer.sku || `${label} ${plainId}`,
    category: inventoryCategoryOf(null, offer.title),
    // Only a metal the title names; never "other" from any word.
    metal: metal && metal !== 'other' ? metal : '',
    karat: '',
    list_price: offer.price ?? '',
    source: 'new_stock',
    acquired_at: today,
    location: 'case',
    status: 'available',
    online_description: offer.description,
    staff_memo: `${label} product ${plainId}`,
  })
}

async function createPieces(db: Db, tenantId: string, userId: string, kind: ChannelKind, plan: ProductPlan, today: string) {
  const parsed = pieceFields(plan.offer, kind, today)
  if (!parsed.success) return { ok: false as const, why: 'invalid' as const }
  const v = parsed.data
  const rows = plan.pieces.map((p) => ({
    tenant_id: tenantId,
    // '' = the BEFORE INSERT trigger gives the next number (as New item).
    sku: p.sku,
    sku_number: 0,
    description: v.description,
    category: v.category,
    metal: v.metal ?? null,
    karat: v.karat,
    cost_basis: v.cost_basis,
    acquired_cost: null,
    list_price: v.list_price,
    source: v.source,
    acquired_at: v.acquired_at,
    location: v.location,
    status: v.status,
    online_description: v.online_description ?? null,
    staff_memo: v.staff_memo,
    import_source: kind,
    import_ref: importRefOf(plan.offer.remoteProductId, p.n),
    created_by: userId,
    updated_by: userId,
  }))
  const { data, error } = await db.from('inventory_items').insert(rows).select('id, sku, import_ref')
  if (error || !data) {
    console.error('[channel-import] insert', error?.code, error?.message)
    return { ok: false as const, why: error?.code === '23505' ? ('conflict' as const) : ('insert_failed' as const) }
  }
  const byRef = new Map(data.map((d) => [d.import_ref, d]))
  const pieces = plan.pieces
    .map((p) => byRef.get(importRefOf(plan.offer.remoteProductId, p.n)))
    .filter((d): d is NonNullable<typeof d> => !!d)
    .map((d) => ({ id: d.id, sku: d.sku }))
  return { ok: true as const, pieces }
}

/**
 * Import the picked products. `db` is the person's own client (the pieces);
 * everything else is the service role after the caller's permission check.
 */
export async function importChannelProducts(args: {
  tenantId: string
  userId: string
  kind: ChannelKind
  remoteProductIds: string[]
  db: Db
}): Promise<ImportResult> {
  const src = await sourceFor(args.tenantId, args.kind)
  if (!src) return { ok: false, error: 'not_connected' }
  const read = await src.readByIds(args.remoteProductIds)
  if (!read.ok) return { ok: false, error: read.error }
  const admin = createAdminClient()
  const facts = await solFacts(admin, args.tenantId, args.kind, src.channelId, read.cands.map((c) => c.sku ?? ''))
  const { offered, skipped } = sortImport(read.cands, { kind: args.kind, ...facts })

  const report: ImportReport = {
    kind: args.kind,
    created: [],
    changed: [],
    failed: [],
    pieceCount: 0,
    linkedCount: 0,
    costToFill: 0,
    photos: { saved: 0, refused: 0, failed: 0 },
  }
  const found = new Set(read.cands.map((c) => c.remoteProductId))
  for (const id of args.remoteProductIds) if (!found.has(id)) report.changed.push({ remoteProductId: id, title: '', why: 'gone' })
  for (const s of skipped) report.changed.push({ remoteProductId: s.remoteProductId, title: s.title, why: s.why })

  // The browser's order is kept (the list it showed).
  const order = new Map(args.remoteProductIds.map((id, i) => [id, i]))
  const picked = offered.sort((a, b) => (order.get(a.remoteProductId) ?? 0) - (order.get(b.remoteProductId) ?? 0))
  if (picked.length === 0) return { ok: true, report }
  const plan = planImport(picked, facts.usedSkus)
  if (!plan.ok) return { ok: false, error: plan.error, pieceCount: plan.pieceCount, max: plan.max }

  const { data: shop, error: shopErr } = await admin.from('tenants').select('timezone').eq('id', args.tenantId).maybeSingle()
  if (shopErr || !shop?.timezone) throw new Error(`tenant timezone: ${shopErr?.message ?? 'missing'}`)
  const today = todayInTimezone(shop.timezone)

  const links: Array<{ sku: string; product_id: string; variant_id: string; inventory_item_id: string; quantity: number }> = []
  const byFirstPiece = new Map<string, ImportedProduct>()
  for (const p of plan.products) {
    const made = await createPieces(args.db, args.tenantId, args.userId, args.kind, p, today)
    if (!made.ok || made.pieces.length === 0) {
      report.failed.push({ remoteProductId: p.offer.remoteProductId, title: p.offer.title, why: made.ok ? 'insert_failed' : made.why })
      continue
    }
    const photos = await copyRemotePictures({
      tenantId: args.tenantId,
      userId: args.userId,
      itemIds: made.pieces.map((x) => x.id),
      urls: p.offer.imageUrls,
      max: IMPORT_PHOTOS_MAX,
      allow: src.allow,
      fetchPicture: src.fetchPicture,
      tag: 'channel-import',
    })
    report.photos.saved += photos.saved
    report.photos.refused += photos.refused
    report.photos.failed += photos.failed
    const first = made.pieces[0]
    const entry: ImportedProduct = {
      remoteProductId: p.offer.remoteProductId,
      title: p.offer.title,
      pieces: made.pieces,
      keptSku: p.keepsSku && first.sku === p.offer.sku,
      linked: false,
      unlinkedWhy: 'link_failed',
      channelQuantity: p.offer.quantityUnknown ? null : p.offer.quantity,
      photosSaved: photos.saved,
    }
    report.created.push(entry)
    report.pieceCount += made.pieces.length
    byFirstPiece.set(first.id, entry)
    links.push({
      sku: first.sku,
      product_id: p.offer.remoteProductId,
      variant_id: p.offer.remoteVariantId,
      inventory_item_id: p.offer.remoteInventoryItemId,
      // The channel's count becomes pushed_quantity; -1 = not counted (WooCommerce).
      quantity: p.offer.quantityUnknown || p.offer.quantity === null ? -1 : p.offer.quantity,
    })
  }
  report.costToFill = report.pieceCount

  // Piece 1 of each product linked (the function checks the piece is for sale online).
  const linkedItemIds: string[] = []
  for (let i = 0; i < links.length; i += 500) {
    const { data, error } = await admin.rpc('channel_listings_link', {
      p_tenant_id: args.tenantId,
      p_channel_id: src.channelId,
      p_links: links.slice(i, i + 500),
      p_user_id: args.userId,
    })
    if (error) {
      console.error('[channel-import] link', error.message)
      continue
    }
    for (const r of data ?? []) {
      const entry = r.o_item_id ? byFirstPiece.get(r.o_item_id) : undefined
      if (!entry) continue
      if (r.o_result === 'linked' || r.o_result === 'already') {
        entry.linked = true
        entry.unlinkedWhy = null
        linkedItemIds.push(r.o_item_id)
      } else if (r.o_result === 'not_for_sale' || r.o_result === 'taken' || r.o_result === 'not_found') {
        entry.unlinkedWhy = r.o_result
      }
    }
  }
  report.linkedCount = linkedItemIds.length

  // Sol is the master: its text, price, photos and count 1 go out now.
  if (linkedItemIds.length > 0) {
    const { data: listings, error } = await admin
      .from('channel_listings')
      .select('id')
      .eq('tenant_id', args.tenantId)
      .eq('channel_id', src.channelId)
      .in('inventory_item_id', linkedItemIds)
    if (error) console.error('[channel-import] listings', error.message)
    const ids = (listings ?? []).map((l) => l.id)
    for (let i = 0; i < ids.length; i += 500) {
      const q = await admin.rpc('channel_outbox_queue', {
        p_tenant_id: args.tenantId,
        p_channel_id: src.channelId,
        p_listing_ids: ids.slice(i, i + 500),
        p_kind: 'upsert_product',
      })
      if (q.error) console.error('[channel-import] queue', q.error.message)
    }
  }

  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'channel_import',
    tableName: 'sales_channels',
    recordId: src.channelId,
    changes: {
      kind: args.kind,
      picked: args.remoteProductIds.length,
      imported_products: report.created.map((c) => c.remoteProductId),
      piece_ids: report.created.flatMap((c) => c.pieces.map((x) => x.id)),
      pieces: report.pieceCount,
      linked: report.linkedCount,
      unlinked: report.created.filter((c) => !c.linked).map((c) => ({ product: c.remoteProductId, why: c.unlinkedWhy })),
      changed: report.changed.map((c) => ({ product: c.remoteProductId, why: c.why })),
      failed: report.failed.map((c) => ({ product: c.remoteProductId, why: c.why })),
      photos: report.photos,
    },
  })
  return { ok: true, report }
}
