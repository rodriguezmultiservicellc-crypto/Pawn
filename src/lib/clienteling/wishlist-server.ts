import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { customerPrice } from '@/lib/supplier-catalog/pricing'
import { namesOf } from './server'
import { WISH_CLOSED_MAX, wishMatch, type StockPiece, type WishKind } from './wishlist'

/**
 * Wish list reads (patches/0248; CLAUDE.md rule 68). customer_wishlist_items
 * has RLS on and NO policy: every function here uses the service role and is
 * called ONLY after the caller checked 'clienteling.use' and that the store
 * has the CRM on. Every query filters tenant_id. A failed read throws — never
 * "no wishes". `loadWishSaleChoices` is the exception to the service role: it
 * reads sales with the PERSON's own client, so it never lists what their
 * sign-in could not open.
 */

/** A piece in stock for a wish, as the card shows it. */
export type WishStockLine = { id: string; sku: string; price: number | null }

export type WishView = {
  id: string
  kind: WishKind
  description: string
  occasion: string | null
  price_when_added: number | null
  /** null = a typed wish: never matched to stock. */
  item_key: string | null
  created_at: string
  added_by_name: string | null
  /** Hearted by the shopper on the shop's website (patches/0277). */
  from_website: boolean
  /** Saved by the shopper on Sol's own online store (patches/0279). */
  from_store: boolean
  /** The piece it was picked from (its SKU as it is now), when it was picked from stock. */
  inventory_item_id: string | null
  inventory_sku: string | null
  /** The catalog item it was picked from, with the customer price NOW (cost + markup). */
  catalog: { style: string; price_now: number | null; discontinued: boolean } | null
  removed_at: string | null
  removed_by_name: string | null
  /** The shopper took the heart off on the website. */
  removed_on_website: boolean
  fulfilled_at: string | null
  fulfilled_by_name: string | null
  fulfilled_sale: { id: string; number: string } | null
  /** Open wishes with an item key only: what is in stock now (wishMatch). */
  stock: { available: WishStockLine[]; count: number; cameIn: number; cheaper: number; lowest: number | null } | null
}

export type CustomerWishlist = {
  open: WishView[]
  /** The latest WISH_CLOSED_MAX removed or got. */
  closed: WishView[]
  /** The person may search the supplier catalog here: they hold the key AND the store has an active connection. */
  catalogOffered: boolean
  /** The store has retail: "Got it" can be tied to a sale. */
  retail: boolean
}

/** How many pieces in stock a wish lists by name; the rest are counted. */
const STOCK_SHOWN = 5

type Raw = {
  id: string
  kind: string
  description: string
  occasion: string | null
  price_when_added: number | null
  item_key: string | null
  stock_when_added: string[]
  inventory_item_id: string | null
  supplier_catalog_item_id: string | null
  added_by: string | null
  source: string
  removed_via_site: boolean
  created_at: string
  removed_at: string | null
  removed_by: string | null
  fulfilled_at: string | null
  fulfilled_by: string | null
  fulfilled_sale_id: string | null
}

const COLS =
  'id, kind, description, occasion, price_when_added, item_key, stock_when_added, inventory_item_id, supplier_catalog_item_id, added_by, source, removed_via_site, created_at, removed_at, removed_by, fulfilled_at, fulfilled_by, fulfilled_sale_id'

const num = (v: unknown): number | null => (v == null ? null : Number(v))

type StockRow = StockPiece & { sku: string }

/**
 * The available, not deleted pieces of these items, every page. wishMatch
 * drops the ones held for an order. The keys go as an ARRAY to
 * inventory_available_by_item_keys (patches/0250) — never through `.in()`:
 * postgrest-js does not escape " or \ there, and keys hold them. The ONE
 * reader of "the pieces of these items": the wish card AND phase 6's daily job.
 */
export async function piecesOf(tenantId: string, keys: ReadonlyArray<string>): Promise<StockRow[]> {
  const admin = createAdminClient()
  const out: StockRow[] = []
  for (const part of chunks([...keys], 200)) {
    const rows = await allRows<{
      id: string
      sku: string
      same_item_key: string | null
      status: string
      list_price: number | null
      reserved_order_id: string | null
      deleted_at: string | null
    }>('clienteling_wish_stock', (lo, hi) =>
      admin
        .rpc('inventory_available_by_item_keys', { p_tenant: tenantId, p_keys: part })
        .select('id, sku, same_item_key, status, list_price, reserved_order_id, deleted_at')
        .order('id')
        .range(lo, hi),
    )
    for (const r of rows) out.push({ ...r, list_price: num(r.list_price) })
  }
  return out
}

/** One customer's wish list: every open wish with what is in stock for it, and the latest removed / got. */
export async function loadCustomerWishlist(tenantId: string, customerId: string, canCatalog: boolean): Promise<CustomerWishlist> {
  const admin = createAdminClient()
  // The latest closed = by WHEN it was closed (removed_at / fulfilled_at, stamped
  // by the database), newest first: the latest of each kind, merged.
  const closedBy = (col: 'removed_at' | 'fulfilled_at') =>
    admin
      .from('customer_wishlist_items')
      .select(COLS)
      .eq('tenant_id', tenantId)
      .eq('customer_id', customerId)
      .not(col, 'is', null)
      .order(col, { ascending: false })
      .order('id')
      .limit(WISH_CLOSED_MAX)
  const [open, removed, got, tenant] = await Promise.all([
    allRows<Raw>('clienteling_wishes_open', (lo, hi) =>
      admin
        .from('customer_wishlist_items')
        .select(COLS)
        .eq('tenant_id', tenantId)
        .eq('customer_id', customerId)
        .is('removed_at', null)
        .is('fulfilled_at', null)
        .order('created_at', { ascending: false })
        .order('id')
        .range(lo, hi),
    ),
    closedBy('removed_at'),
    closedBy('fulfilled_at'),
    admin.from('tenants').select('has_retail').eq('id', tenantId).maybeSingle(),
  ])
  if (removed.error || got.error) throw new Error(`clienteling wishes: not read (${(removed.error ?? got.error)!.message})`)
  if (tenant.error || !tenant.data) throw new Error(`clienteling wishes: the store was not read (${tenant.error?.message ?? 'missing'})`)

  // The supplier catalog is offered only with the key AND an active connection.
  let catalogOffered = false
  if (canCatalog) {
    const { count, error } = await admin
      .from('supplier_connections')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
      .eq('is_active', true)
    if (error) throw new Error(`clienteling wishes: supplier connections not read (${error.message})`)
    catalogOffered = (count ?? 0) > 0
  }

  const closedAt = (w: Raw) => Date.parse(w.removed_at ?? w.fulfilled_at ?? '') || 0
  const closedRows = ([...(removed.data ?? []), ...(got.data ?? [])] as Raw[])
    .sort((a, b) => closedAt(b) - closedAt(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, WISH_CLOSED_MAX)
  const all = [...open, ...closedRows]

  // What is in stock now, for the open wishes that have an item.
  const keys = [...new Set(open.map((w) => w.item_key).filter((k): k is string => !!k))]
  const pieces = keys.length > 0 ? await piecesOf(tenantId, keys) : []

  // The pieces they were picked from (their SKU as it is now).
  const skus = new Map<string, string>()
  for (const part of chunks([...new Set(all.map((w) => w.inventory_item_id).filter((x): x is string => !!x))], 100)) {
    const { data, error } = await admin.from('inventory_items').select('id, sku').eq('tenant_id', tenantId).in('id', part)
    if (error) throw new Error(`clienteling wishes: pieces not read (${error.message})`)
    for (const i of data ?? []) skus.set(i.id, i.sku)
  }

  // The catalog items they were picked from, with the customer price now.
  const catalog = new Map<string, { style: string; price_now: number | null; discontinued: boolean }>()
  const catalogIds = [...new Set(all.map((w) => w.supplier_catalog_item_id).filter((x): x is string => !!x))]
  if (catalogIds.length > 0) {
    const items: { id: string; style_number: string; cost: number | null; discontinued_at: string | null; connection_id: string }[] = []
    for (const part of chunks(catalogIds, 100)) {
      const { data, error } = await admin
        .from('supplier_catalog_items')
        .select('id, style_number, cost, discontinued_at, connection_id')
        .eq('tenant_id', tenantId)
        .in('id', part)
      if (error) throw new Error(`clienteling wishes: catalog items not read (${error.message})`)
      items.push(...(data ?? []))
    }
    const connIds = [...new Set(items.map((i) => i.connection_id))]
    const markup = new Map<string, number>()
    if (connIds.length > 0) {
      const { data: conns, error } = await admin
        .from('supplier_connections')
        .select('id, markup_pct')
        .eq('tenant_id', tenantId)
        .in('id', connIds)
      if (error) throw new Error(`clienteling wishes: supplier connections not read (${error.message})`)
      for (const c of conns ?? []) markup.set(c.id, Number(c.markup_pct))
    }
    for (const i of items) {
      const m = markup.get(i.connection_id)
      catalog.set(i.id, {
        style: i.style_number,
        price_now: m === undefined ? null : customerPrice(num(i.cost), m),
        discontinued: i.discontinued_at !== null,
      })
    }
  }

  // The sales they were got with.
  const sales = new Map<string, string>()
  for (const part of chunks([...new Set(all.map((w) => w.fulfilled_sale_id).filter((x): x is string => !!x))], 100)) {
    const { data, error } = await admin.from('sales').select('id, sale_number').eq('tenant_id', tenantId).in('id', part)
    if (error) throw new Error(`clienteling wishes: sales not read (${error.message})`)
    for (const s of data ?? []) sales.set(s.id, String(s.sale_number ?? ''))
  }

  const people = new Set<string>()
  for (const w of all) for (const id of [w.added_by, w.removed_by, w.fulfilled_by]) if (id) people.add(id)
  const names = await namesOf([...people])
  const nameOf = (id: string | null) => (id ? names.get(id) ?? '—' : null)

  const view = (w: Raw): WishView => {
    const price = num(w.price_when_added)
    const isOpen = w.removed_at === null && w.fulfilled_at === null
    const match =
      w.item_key && isOpen
        ? wishMatch(
            { item_key: w.item_key, price_when_added: price, stock_when_added: w.stock_when_added ?? [], removed_at: w.removed_at, fulfilled_at: w.fulfilled_at },
            pieces,
          )
        : null
    return {
      id: w.id,
      kind: w.kind as WishKind,
      description: w.description,
      occasion: w.occasion,
      price_when_added: price,
      item_key: w.item_key,
      created_at: w.created_at,
      added_by_name: w.added_by ? nameOf(w.added_by) : null,
      from_website: w.source === 'website',
      from_store: w.source === 'store',
      inventory_item_id: w.inventory_item_id,
      inventory_sku: w.inventory_item_id ? skus.get(w.inventory_item_id) ?? null : null,
      catalog: w.supplier_catalog_item_id ? catalog.get(w.supplier_catalog_item_id) ?? null : null,
      removed_at: w.removed_at,
      removed_by_name: nameOf(w.removed_by),
      removed_on_website: w.removed_via_site === true,
      fulfilled_at: w.fulfilled_at,
      fulfilled_by_name: nameOf(w.fulfilled_by),
      fulfilled_sale: w.fulfilled_sale_id ? { id: w.fulfilled_sale_id, number: sales.get(w.fulfilled_sale_id) ?? '' } : null,
      stock: match
        ? {
            available: match.available.slice(0, STOCK_SHOWN).map((p) => ({ id: p.id, sku: p.sku, price: p.list_price })),
            count: match.available.length,
            cameIn: match.cameIn.length,
            cheaper: match.cheaper.length,
            lowest: match.lowestCents === null ? null : match.lowestCents / 100,
          }
        : null,
    }
  }

  return {
    open: open.map(view),
    closed: closedRows.map(view),
    catalogOffered,
    retail: tenant.data.has_retail === true,
  }
}

export type WishSaleChoice = { id: string; number: string; amount: number | null; layaway: boolean }

/**
 * The sales a wish can be marked "got it" with: this customer's latest 10
 * that are not voided — completed ones and open layaways (a layaway is a
 * sale with sale_kind 'layaway'). A cancelled layaway's sale is status
 * 'voided' with voided_at left empty (rule 47), so the status is checked too.
 * Read with the PERSON's own client. Throws on a failed read. The database
 * checks the chosen one again.
 */
export async function loadWishSaleChoices(a: {
  supabase: SupabaseClient<Database>
  tenantId: string
  customerId: string
}): Promise<WishSaleChoice[]> {
  const { data, error } = await a.supabase
    .from('sales')
    .select('id, sale_number, sale_kind, total')
    .eq('tenant_id', a.tenantId)
    .eq('customer_id', a.customerId)
    .is('deleted_at', null)
    .is('voided_at', null)
    .neq('status', 'voided')
    .or('completed_at.not.is.null,sale_kind.eq.layaway')
    .order('created_at', { ascending: false })
    .order('id')
    .limit(10)
  if (error) throw new Error(`clienteling wishes: sales not read (${error.message})`)
  return (data ?? []).map((s) => ({ id: s.id, number: String(s.sale_number ?? ''), amount: num(s.total), layaway: s.sale_kind === 'layaway' }))
}
