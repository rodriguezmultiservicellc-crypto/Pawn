'use server'

/**
 * Supplier catalog (patches/0217; Eddy, 2026-12-09 — the Quality Gold brief).
 * Every action: 'inventory.supplier_catalog' first (supplierContext), the
 * service role second. The catalog is the supplier's, licensed to THIS store:
 * every read and write is filtered to the active store.
 *
 * Import = start → batches → finish. The browser reads the file and sends the
 * mapped columns of each row; the server maps and checks them again
 * (mapSupplierRows) before supplier_catalog_load.
 */

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { supplierContext, SUPPLIERS } from '@/lib/supplier-catalog/server'
import { IMPORT_BATCH, mapSupplierRows, SUPPLIER_FIELDS, type SupplierMapping } from '@/lib/supplier-catalog/fields'
import { customerPrice } from '@/lib/supplier-catalog/pricing'
import { lookupQgoldPublic } from '@/lib/supplier-catalog/qgold-public'
import { inventoryFieldsFromCatalog } from '@/lib/supplier-catalog/to-inventory'
import { copySupplierPictures } from '@/lib/supplier-catalog/copy-images-server'
import { inventoryItemCreateSchema } from '@/lib/validations/inventory'
import { todayInTimezone } from '@/lib/jurisdictions/rules'

const PATH = '/inventory/supplier-catalog'

// ── Connection ─────────────────────────────────────────────────────────────

const connectionSchema = z.object({
  id: z.string().uuid().nullable(),
  supplier: z.enum(SUPPLIERS),
  vendorId: z.string().uuid().nullable(),
  newVendorName: z.string().trim().max(120),
  accountNumber: z.string().trim().max(60),
  markupPct: z.coerce.number().min(0).max(1000).finite(),
  notes: z.string().trim().max(2000),
})
export type ConnectionInput = z.input<typeof connectionSchema>

export type ConnectionResult = { ok: true; id: string } | { ok: false; error: 'invalid' | 'vendor_required' | 'duplicate' | 'failed' }

export async function saveConnectionAction(input: ConnectionInput): Promise<ConnectionResult> {
  const { tenantId, userId, admin } = await supplierContext()
  const parsed = connectionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data

  // The supplier is one of the store's vendors (rule 38): picked, or made here.
  let vendorId = v.vendorId
  if (!v.id && !vendorId) {
    if (!v.newVendorName) return { ok: false, error: 'vendor_required' }
    const { data: vendor, error } = await admin
      .from('vendors')
      .insert({ tenant_id: tenantId, name: v.newVendorName, created_by: userId })
      .select('id')
      .single()
    if (error || !vendor) return { ok: false, error: error?.code === '23505' ? 'duplicate' : 'failed' }
    vendorId = vendor.id
    await logAudit({ tenantId, userId, action: 'create', tableName: 'vendors', recordId: vendor.id, changes: { name: v.newVendorName, from: 'supplier_catalog' } })
  }

  const fields = {
    supplier: v.supplier,
    account_number: v.accountNumber || null,
    markup_pct: Math.round(v.markupPct * 10000) / 10000,
    notes: v.notes || null,
  }
  const { data, error } = v.id
    ? await admin.from('supplier_connections').update(fields).eq('id', v.id).eq('tenant_id', tenantId).is('deleted_at', null).select('id').single()
    : await admin.from('supplier_connections').insert({ ...fields, tenant_id: tenantId, vendor_id: vendorId as string, created_by: userId }).select('id').single()
  if (error || !data) return { ok: false, error: error?.code === '23505' ? 'duplicate' : 'failed' }

  await logAudit({ tenantId, userId, action: v.id ? 'update' : 'create', tableName: 'supplier_connections', recordId: data.id, changes: { ...fields, vendor_id: vendorId } })
  revalidatePath(PATH)
  return { ok: true, id: data.id }
}

// ── Import ─────────────────────────────────────────────────────────────────

const mappingSchema = z
  .record(z.string(), z.string().max(200))
  .transform((m) => {
    const out: SupplierMapping = {}
    for (const f of SUPPLIER_FIELDS) if (typeof m[f] === 'string' && m[f]) out[f] = m[f]
    return out
  })

const startSchema = z.object({
  connectionId: z.string().uuid(),
  fileName: z.string().trim().min(1).max(255),
  kind: z.enum(['full', 'update']),
  mapping: mappingSchema,
})

export type StartResult = { ok: true; importId: string } | { ok: false; error: 'invalid' | 'no_style_column' | 'running' | 'failed' }

export async function startImportAction(input: z.input<typeof startSchema>): Promise<StartResult> {
  const { tenantId, userId, admin } = await supplierContext()
  const parsed = startSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  if (!v.mapping.style_number) return { ok: false, error: 'no_style_column' }

  // The mapping is kept for the next file of this supplier.
  const { error: mapErr } = await admin
    .from('supplier_connections')
    .update({ column_map: v.mapping })
    .eq('id', v.connectionId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
  if (mapErr) return { ok: false, error: 'failed' }

  const { data, error } = await admin.rpc('supplier_catalog_import_start', {
    p_tenant_id: tenantId,
    p_connection_id: v.connectionId,
    p_user_id: userId,
    p_file_name: v.fileName,
    p_kind: v.kind,
  })
  if (error || !data) return { ok: false, error: error?.message.includes('supplier_import_running') ? 'running' : 'failed' }
  return { ok: true, importId: data }
}

const batchSchema = z.object({
  importId: z.string().uuid(),
  mapping: mappingSchema,
  rows: z
    .array(z.object({ n: z.number().int().min(2), cells: z.record(z.string(), z.string().max(4000)) }))
    .max(IMPORT_BATCH),
})

export type BatchResult =
  | { ok: true; loaded: number; inserted: number; updated: number; rejected: number }
  | { ok: false; error: 'invalid' | 'failed' }

export async function loadBatchAction(input: z.input<typeof batchSchema>): Promise<BatchResult> {
  const { tenantId, admin } = await supplierContext()
  const parsed = batchSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const { importId, mapping, rows } = parsed.data

  const mapped = mapSupplierRows(rows.map((r) => r.cells), mapping, 2, new Set(), rows.map((r) => r.n))
  const { data, error } = await admin.rpc('supplier_catalog_load', {
    p_tenant_id: tenantId,
    p_import_id: importId,
    p_rows: mapped.rows,
    p_rejected: mapped.rejected,
    p_problems: mapped.problems,
  })
  if (error) {
    console.error('[supplier-catalog] load', error.message)
    return { ok: false, error: 'failed' }
  }
  const d = (data ?? {}) as { loaded?: number; inserted?: number; updated?: number }
  return { ok: true, loaded: d.loaded ?? 0, inserted: d.inserted ?? 0, updated: d.updated ?? 0, rejected: mapped.rejected }
}

export async function finishImportAction(importId: string, failed: boolean): Promise<{ ok: boolean }> {
  const { tenantId, userId, admin } = await supplierContext()
  if (!z.string().uuid().safeParse(importId).success) return { ok: false }
  const { data, error } = await admin.rpc('supplier_catalog_import_finish', {
    p_tenant_id: tenantId,
    p_import_id: importId,
    p_error: failed ? 'stopped before the end of the file' : undefined,
  })
  if (error) return { ok: false }
  await logAudit({ tenantId, userId, action: 'create', tableName: 'supplier_catalog_imports', recordId: importId, changes: (data ?? {}) as Record<string, unknown> })
  revalidatePath(PATH)
  return { ok: true }
}

// ── Look up ────────────────────────────────────────────────────────────────

export type CatalogHit = {
  id: string
  styleNumber: string
  description: string | null
  category: string | null
  metal: string | null
  karat: string | null
  weightGrams: number | null
  dimensions: string | null
  cost: number | null
  price: number | null
  msrp: number | null
  inStock: boolean | null
  stockQty: number | null
  imageUrls: string[]
  discontinued: boolean
}

const PAGE = 50

export async function searchCatalogAction(
  connectionId: string,
  q: string,
  inStockOnly: boolean,
  offset = 0,
): Promise<{ hits: CatalogHit[]; more: boolean }> {
  const { tenantId, admin } = await supplierContext()
  if (!z.string().uuid().safeParse(connectionId).success) return { hits: [], more: false }
  const { data: conn } = await admin
    .from('supplier_connections')
    .select('markup_pct')
    .eq('id', connectionId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!conn) return { hits: [], more: false }
  const markup = Number(conn.markup_pct)

  const { data, error } = await admin.rpc('supplier_catalog_search', {
    p_tenant_id: tenantId,
    p_connection_id: connectionId,
    p_terms: String(q ?? '').slice(0, 120).split(/\s+/).filter(Boolean),
    p_in_stock_only: !!inStockOnly,
    p_limit: PAGE + 1,
    p_offset: Math.max(0, Math.trunc(Number(offset) || 0)),
  })
  if (error) throw new Error(error.message)
  const rows = data ?? []
  return {
    more: rows.length > PAGE,
    hits: rows.slice(0, PAGE).map((r) => {
      const cost = r.cost == null ? null : Number(r.cost)
      return {
        id: r.id,
        styleNumber: r.style_number,
        description: r.description,
        category: r.category,
        metal: r.metal,
        karat: r.karat,
        weightGrams: r.weight_grams == null ? null : Number(r.weight_grams),
        dimensions: r.dimensions,
        cost,
        price: customerPrice(cost, markup),
        msrp: r.msrp == null ? null : Number(r.msrp),
        inStock: r.in_stock,
        stockQty: r.stock_qty,
        imageUrls: r.image_urls ?? [],
        discontinued: r.discontinued_at != null,
      }
    }),
  }
}

// ── One item at a time (patches/0218; Eddy, 2026-12-09: "1 by 1, I give you
//    the catalog number in the book") ─────────────────────────────────────────

export type QgoldFillResult =
  | { ok: true; item: CatalogItemDraft; discontinued: boolean }
  | { ok: false; error: 'not_quality_gold' | 'bad_style' | 'not_found' | 'unavailable' }

/** What the Add one item form holds: every field as typed text. */
export type CatalogItemDraft = {
  style_number: string
  description: string
  category: string
  metal: string
  karat: string
  weight_grams: string
  dimensions: string
  cost: string
  msrp: string
  stock_qty: string
  in_stock: '' | 'yes' | 'no'
  images: string
}

const draftText = (v: string | number | null | undefined) => (v == null ? '' : String(v))

/** Fill the form from Quality Gold's PUBLIC page data for ONE style (rule 60):
 *  no login, nothing saved — the clerk checks it and types the cost. */
export async function fillFromQualityGoldAction(connectionId: string, style: string): Promise<QgoldFillResult> {
  const { tenantId, admin } = await supplierContext()
  if (!z.string().uuid().safeParse(connectionId).success) return { ok: false, error: 'not_quality_gold' }
  const { data: conn } = await admin
    .from('supplier_connections')
    .select('supplier')
    .eq('id', connectionId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (conn?.supplier !== 'quality_gold') return { ok: false, error: 'not_quality_gold' }
  const found = await lookupQgoldPublic(String(style ?? '').slice(0, 60))
  if (!found.ok) return found
  const r = found.row
  return {
    ok: true,
    discontinued: found.discontinued,
    item: {
      style_number: r.style_number,
      description: draftText(r.description),
      category: draftText(r.category),
      metal: draftText(r.metal),
      karat: draftText(r.karat),
      weight_grams: draftText(r.weight_grams),
      dimensions: draftText(r.dimensions),
      cost: draftText(r.cost),
      msrp: draftText(r.msrp),
      stock_qty: draftText(r.stock_qty),
      in_stock: r.in_stock == null ? '' : r.in_stock ? 'yes' : 'no',
      images: r.image_urls.join('\n'),
    },
  }
}

const draftSchema = z.object({
  style_number: z.string().max(80),
  description: z.string().max(2000),
  category: z.string().max(120),
  metal: z.string().max(120),
  karat: z.string().max(40),
  weight_grams: z.string().max(40),
  dimensions: z.string().max(255),
  cost: z.string().max(40),
  msrp: z.string().max(40),
  stock_qty: z.string().max(20),
  in_stock: z.enum(['', 'yes', 'no']),
  images: z.string().max(12000),
})

export type SaveItemResult =
  | { ok: true; id: string }
  | { ok: false; error: 'invalid' | 'failed'; problems?: string[] }

/** Save ONE item to the connection's catalog — checked by the same
 *  mapSupplierRows the file import uses; a bad number is refused, not blanked. */
export async function saveCatalogItemAction(connectionId: string, draft: CatalogItemDraft): Promise<SaveItemResult> {
  const { tenantId, userId, admin } = await supplierContext()
  const parsed = draftSchema.safeParse(draft)
  if (!parsed.success || !z.string().uuid().safeParse(connectionId).success) return { ok: false, error: 'invalid' }
  const d = parsed.data
  const cells: Record<string, string> = { ...d, image_1: d.images.replace(/\s+/g, ' ') }
  const identity: SupplierMapping = {
    style_number: 'style_number', description: 'description', category: 'category', metal: 'metal', karat: 'karat',
    weight_grams: 'weight_grams', dimensions: 'dimensions', cost: 'cost', msrp: 'msrp',
    in_stock: 'in_stock', stock_qty: 'stock_qty', image_1: 'image_1',
  }
  const mapped = mapSupplierRows([cells], identity)
  if (mapped.rows.length !== 1 || mapped.problems.length > 0) {
    return { ok: false, error: 'invalid', problems: mapped.problems.map((p) => p.reason) }
  }
  const { data, error } = await admin.rpc('supplier_catalog_item_save', {
    p_tenant_id: tenantId,
    p_connection_id: connectionId,
    p_row: mapped.rows[0],
  })
  if (error || !data) {
    console.error('[supplier-catalog] item save', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({ tenantId, userId, action: 'update', tableName: 'supplier_catalog_items', recordId: data, changes: { ...mapped.rows[0], via: 'one_item' } })
  revalidatePath(PATH)
  return { ok: true, id: data }
}

// ── Add to inventory (Eddy, 2026-12-09) ─────────────────────────────────────

export type AddToInventoryResult =
  | { ok: true; inventoryId: string; sku: string; photos: number }
  | { ok: false; error: 'not_found' | 'no_cost' | 'invalid' | 'failed' }

/**
 * ONE piece of a catalog item into store inventory — the store has it in
 * hand. Checked by the same inventoryItemCreateSchema as Inventory > New item
 * and inserted with the clerk's own client (RLS, like New item); the catalog
 * row itself never becomes inventory (rule 60). A cost is required: it is the
 * piece's cost basis.
 */
export async function addCatalogItemToInventoryAction(itemId: string): Promise<AddToInventoryResult> {
  const { ctx, tenantId, userId, admin } = await supplierContext()
  if (!z.string().uuid().safeParse(itemId).success) return { ok: false, error: 'not_found' }

  const { data: item } = await admin
    .from('supplier_catalog_items')
    .select('id, connection_id, style_number, description, category, metal, karat, weight_grams, cost, image_urls')
    .eq('id', itemId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (!item) return { ok: false, error: 'not_found' }
  if (item.cost == null) return { ok: false, error: 'no_cost' }

  const [{ data: conn }, { data: shop }] = await Promise.all([
    admin
      .from('supplier_connections')
      .select('supplier, markup_pct, vendor:vendors(name)')
      .eq('id', item.connection_id)
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    admin.from('tenants').select('timezone').eq('id', tenantId).maybeSingle(),
  ])
  if (!conn) return { ok: false, error: 'not_found' }
  const vendorName = (conn.vendor as { name: string } | null)?.name ?? ''
  // The brand a catalog piece gets. The wish list's guard (patches/0248,
  // customer_wishlist_items_guard) works out a catalog wish's item key with
  // this same rule: change both.
  const supplierName = conn.supplier === 'quality_gold' ? 'Quality Gold' : vendorName
  const cost = Number(item.cost)

  const fields = inventoryFieldsFromCatalog(
    {
      style_number: item.style_number,
      description: item.description,
      category: item.category,
      metal: item.metal,
      karat: item.karat,
      weight_grams: item.weight_grams == null ? null : Number(item.weight_grams),
      cost,
      image_urls: item.image_urls ?? [],
    },
    {
      supplierName,
      vendorName: vendorName || supplierName,
      price: customerPrice(cost, Number(conn.markup_pct)),
      today: todayInTimezone(shop?.timezone ?? 'America/New_York'),
    },
  )
  const parsed = inventoryItemCreateSchema.safeParse(fields)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data

  // The BEFORE INSERT trigger gives the SKU (sku '' → next number), as New item.
  const { data, error } = await ctx.supabase
    .from('inventory_items')
    .insert({
      tenant_id: tenantId,
      sku: '',
      sku_number: 0,
      description: v.description,
      category: v.category,
      brand: v.brand,
      model: v.model,
      metal: v.metal ?? null,
      karat: v.karat,
      weight_grams: v.weight_grams,
      cost_basis: v.cost_basis,
      acquired_cost: v.acquired_cost,
      list_price: v.list_price,
      source: v.source,
      condition: v.condition ?? null,
      source_vendor: v.source_vendor,
      acquired_at: v.acquired_at,
      location: v.location,
      status: v.status,
      staff_memo: v.staff_memo,
      created_by: userId,
      updated_by: userId,
    })
    .select('id, sku')
    .single()
  if (error || !data) {
    console.error('[supplier-catalog] to inventory', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'create',
    tableName: 'inventory_items',
    recordId: data.id,
    changes: { from: 'supplier_catalog', supplier_catalog_item_id: item.id, style: item.style_number, cost_basis: v.cost_basis, list_price: v.list_price },
  })
  // The supplier's pictures become the piece's own photos (Eddy, 2026-12-09).
  const photos = await copySupplierPictures({ tenantId, userId, itemIds: [data.id], urls: item.image_urls ?? [] })
  revalidatePath('/inventory')
  return { ok: true, inventoryId: data.id, sku: data.sku, photos }
}
