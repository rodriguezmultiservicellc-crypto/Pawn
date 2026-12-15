'use server'

import { revalidatePath } from 'next/cache'
import { logAudit } from '@/lib/audit'
import { clientelingScope as scope, isUuid as uuid } from '@/lib/clienteling/followup-writes'
import {
  WISH_SEARCH_MAX,
  cleanWish,
  type WishCatalogHit,
  type WishError,
  type WishInventoryHit,
} from '@/lib/clienteling/wishlist'
import { loadWishSaleChoices, type WishSaleChoice } from '@/lib/clienteling/wishlist-server'
import { inventorySearchFilters } from '@/lib/inventory/search'
import { customerPrice } from '@/lib/supplier-catalog/pricing'
import type { Database } from '@/types/database'

/**
 * The wish list of the Sales CRM (patches/0248; CLAUDE.md rule 68). Every
 * action: 'clienteling.use' first, then the store's switch, then the record
 * is in this store, then the write (service role: the table has no policy).
 * Searching the supplier catalog also needs 'inventory.supplier_catalog'
 * (rule 60) and answers the customer price, never the cost.
 *
 * A wish is never edited: added, then removed once or got once. Closing is a
 * conditional update on "still open"; one that lands on no row answers
 * 'wish_closed', never ok. The database stamps the moments and fills what a
 * wish is matched with.
 */

export type WishActionError = 'off' | 'not_found' | 'not_allowed' | 'failed' | 'bad_wish_item' | 'wish_closed' | 'bad_link' | 'no_catalog'
type Result<E extends string = never> = { ok: true } | { ok: false; error: WishActionError | E }

function refresh(customerId: string) {
  revalidatePath(`/customers/${customerId}/sales-crm`)
  revalidatePath(`/customers/${customerId}`)
}

/** Words typed into a search, cut to a sane length. Empty = no search (nothing is listed). */
const typedSearch = (q: unknown) => String(q ?? '').trim().slice(0, 120)

/**
 * Pieces of stock, found by the Inventory list's own search words
 * (inventorySearchFilters), any status but deleted, newest first. Read with
 * the PERSON's own sign-in (RLS as on Inventory). Never a cost.
 */
export async function searchWishInventoryAction(input: {
  q: string
}): Promise<{ ok: true; hits: WishInventoryHit[] } | { ok: false; error: 'off' | 'failed' }> {
  const s = await scope()
  if (!s.ok) return s
  const filters = inventorySearchFilters(typedSearch(input.q))
  // Nothing searchable typed (only punctuation, say): nothing is listed.
  if (filters.length === 0) return { ok: true, hits: [] }
  let query = s.supabase
    .from('inventory_items')
    .select('id, sku, description, list_price, status')
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
  for (const f of filters) query = query.or(f)
  const { data, error } = await query.order('created_at', { ascending: false }).order('id').limit(WISH_SEARCH_MAX)
  if (error) {
    console.error('[clienteling] wish stock search', error.message)
    return { ok: false, error: 'failed' }
  }
  return {
    ok: true,
    hits: (data ?? []).map((r) => ({
      id: r.id,
      sku: r.sku,
      description: r.description,
      price: r.list_price == null ? null : Number(r.list_price),
      status: r.status,
    })),
  }
}

/**
 * The store's supplier catalog, through supplier_catalog_search (never read
 * whole — rule 60), active connections only. Needs 'inventory.supplier_catalog'.
 * Answers the customer price (cost + the connection's markup), never the cost.
 */
export async function searchWishCatalogAction(input: {
  q: string
}): Promise<{ ok: true; hits: WishCatalogHit[] } | { ok: false; error: 'off' | 'not_allowed' | 'no_catalog' | 'failed' }> {
  const s = await scope()
  if (!s.ok) return s
  if (!s.can('inventory.supplier_catalog')) return { ok: false, error: 'not_allowed' }
  const { data: conns, error: cErr } = await s.admin
    .from('supplier_connections')
    .select('id, markup_pct')
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .eq('is_active', true)
  if (cErr) return { ok: false, error: 'failed' }
  if (!conns || conns.length === 0) return { ok: false, error: 'no_catalog' }
  const q = typedSearch(input.q)
  if (q === '') return { ok: true, hits: [] }
  // One search per ACTIVE connection (a store has few), so a switched-off
  // connection's rows never crowd out an active one's; merged in the order
  // supplier_catalog_search uses (exact style first, live before
  // discontinued, then style number).
  const terms = q.split(/\s+/).filter(Boolean)
  const answers = await Promise.all(
    conns.map(async (c) => {
      const { data, error } = await s.admin.rpc('supplier_catalog_search', {
        p_tenant_id: s.tenantId,
        p_connection_id: c.id,
        p_terms: terms,
        p_in_stock_only: false,
        p_limit: WISH_SEARCH_MAX,
        p_offset: 0,
      })
      if (error) throw new Error(error.message)
      const m = Number(c.markup_pct)
      return (data ?? []).map((r) => ({
        exact: terms.length === 1 && r.style_number.toLowerCase() === terms[0].toLowerCase(),
        hit: {
          id: r.id,
          style: r.style_number,
          description: r.description,
          price: customerPrice(r.cost == null ? null : Number(r.cost), m),
          discontinued: r.discontinued_at != null,
        } satisfies WishCatalogHit,
      }))
    }),
  ).catch((e: unknown) => {
    console.error('[clienteling] wish catalog search', e instanceof Error ? e.message : e)
    return null
  })
  if (!answers) return { ok: false, error: 'failed' }
  const hits: WishCatalogHit[] = answers
    .flat()
    .sort(
      (a, b) =>
        Number(b.exact) - Number(a.exact) ||
        Number(a.hit.discontinued) - Number(b.hit.discontinued) ||
        (a.hit.style < b.hit.style ? -1 : a.hit.style > b.hit.style ? 1 : 0),
    )
    .slice(0, WISH_SEARCH_MAX)
    .map((x) => x.hit)
  return { ok: true, hits }
}

type WishInsert = Database['public']['Tables']['customer_wishlist_items']['Insert']

/**
 * Add a wish. From stock: the piece's id. From the catalog: the catalog
 * item's id (and 'inventory.supplier_catalog'); the price quoted is worked
 * out HERE (customerPrice). Typed: the words. The database writes the rest.
 */
export async function addWishAction(input: {
  customerId: string
  kind: string
  inventoryItemId: string | null
  catalogItemId: string | null
  description: string
  occasion: string
}): Promise<Result<WishError>> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(input.customerId)) return { ok: false, error: 'not_found' }
  const clean = cleanWish(input)
  if (!clean.ok) return clean

  const { data: customer, error: cErr } = await s.admin
    .from('customers')
    .select('id')
    .eq('id', input.customerId)
    .eq('tenant_id', s.tenantId)
    .is('deleted_at', null)
    .is('merged_into_id', null)
    .maybeSingle()
  if (cErr) return { ok: false, error: 'failed' }
  if (!customer) return { ok: false, error: 'not_found' }

  const row: WishInsert = {
    tenant_id: s.tenantId,
    customer_id: customer.id,
    kind: clean.value.kind,
    occasion: clean.value.occasion,
    added_by: s.userId,
  }
  if (clean.value.kind === 'inventory') {
    if (!uuid(input.inventoryItemId)) return { ok: false, error: 'bad_wish_item' }
    const { data: piece, error: pErr } = await s.admin
      .from('inventory_items')
      .select('id')
      .eq('id', input.inventoryItemId)
      .eq('tenant_id', s.tenantId)
      .is('deleted_at', null)
      .maybeSingle()
    if (pErr) return { ok: false, error: 'failed' }
    if (!piece) return { ok: false, error: 'bad_wish_item' }
    row.inventory_item_id = piece.id
  } else if (clean.value.kind === 'catalog') {
    if (!s.can('inventory.supplier_catalog')) return { ok: false, error: 'not_allowed' }
    if (!uuid(input.catalogItemId)) return { ok: false, error: 'bad_wish_item' }
    const { data: item, error: iErr } = await s.admin
      .from('supplier_catalog_items')
      .select('id, cost, connection_id')
      .eq('id', input.catalogItemId)
      .eq('tenant_id', s.tenantId)
      .maybeSingle()
    if (iErr) return { ok: false, error: 'failed' }
    if (!item) return { ok: false, error: 'bad_wish_item' }
    const { data: conn, error: kErr } = await s.admin
      .from('supplier_connections')
      .select('markup_pct')
      .eq('id', item.connection_id)
      .eq('tenant_id', s.tenantId)
      .is('deleted_at', null)
      .eq('is_active', true)
      .maybeSingle()
    if (kErr) return { ok: false, error: 'failed' }
    if (!conn) return { ok: false, error: 'bad_wish_item' }
    row.supplier_catalog_item_id = item.id
    row.price_when_added = customerPrice(item.cost == null ? null : Number(item.cost), Number(conn.markup_pct))
  } else {
    row.description = clean.value.description ?? ''
  }

  const { data, error } = await s.admin.from('customer_wishlist_items').insert(row).select('id').single()
  if (error || !data) {
    // The guard trigger's refusals (patches/0248).
    if (error?.message.includes('customer_wish_bad_item')) return { ok: false, error: 'bad_wish_item' }
    if (error?.message.includes('customer_wish_wrong_store')) return { ok: false, error: 'not_found' }
    console.error('[clienteling] add wish', error?.message)
    return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'create',
    tableName: 'customer_wishlist_items',
    recordId: data.id,
    changes: {
      customer_id: customer.id,
      kind: row.kind,
      inventory_item_id: row.inventory_item_id ?? null,
      supplier_catalog_item_id: row.supplier_catalog_item_id ?? null,
      occasion: row.occasion,
    },
  })
  refresh(customer.id)
  return { ok: true }
}

type ClosePatch = { removed_by: string } | { fulfilled_by: string; fulfilled_sale_id: string | null }

/** Remove or got it: an OPEN wish of this store, closed with a conditional update. Audited. */
async function closeWish(wishId: string, patch: (userId: string) => ClosePatch): Promise<Result> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(wishId)) return { ok: false, error: 'not_found' }
  const { data: w, error } = await s.admin
    .from('customer_wishlist_items')
    .select('id, customer_id, removed_at, fulfilled_at')
    .eq('id', wishId)
    .eq('tenant_id', s.tenantId)
    .maybeSingle()
  if (error) return { ok: false, error: 'failed' }
  if (!w) return { ok: false, error: 'not_found' }
  if (w.removed_at || w.fulfilled_at) return { ok: false, error: 'wish_closed' }
  const p = patch(s.userId)
  const { data, error: uErr } = await s.admin
    .from('customer_wishlist_items')
    .update(p)
    .eq('id', w.id)
    .eq('tenant_id', s.tenantId)
    .is('removed_at', null)
    .is('fulfilled_at', null)
    .select('id')
  if (uErr) {
    if (uErr.message.includes('customer_wish_wrong_sale')) return { ok: false, error: 'bad_link' }
    if (uErr.message.includes('customer_wish_closed')) return { ok: false, error: 'wish_closed' }
    console.error('[clienteling] close wish', uErr.message)
    return { ok: false, error: 'failed' }
  }
  if (!data || data.length === 0) return { ok: false, error: 'wish_closed' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'update',
    tableName: 'customer_wishlist_items',
    recordId: w.id,
    changes: p,
  })
  refresh(w.customer_id)
  return { ok: true }
}

export async function removeWishAction(input: { wishId: string }): Promise<Result> {
  return closeWish(input.wishId, (userId) => ({ removed_by: userId }))
}

/** Got it. The sale is optional; the database checks it is this customer's, not voided. */
export async function fulfillWishAction(input: { wishId: string; saleId: string | null }): Promise<Result> {
  // A shape check only (reads nothing); closeWish checks the permission first.
  if (input.saleId !== null && !uuid(input.saleId)) return { ok: false, error: 'bad_link' }
  return closeWish(input.wishId, (userId) => ({ fulfilled_by: userId, fulfilled_sale_id: input.saleId }))
}

/** The customer's latest sales, for the Got it form. Reads only; empty when the store has no retail. */
export async function loadWishSalesAction(input: {
  customerId: string
}): Promise<{ ok: true; sales: WishSaleChoice[] } | { ok: false; error: 'off' | 'not_found' | 'failed' }> {
  const s = await scope()
  if (!s.ok) return s
  if (!uuid(input.customerId)) return { ok: false, error: 'not_found' }
  try {
    const [customer, tenant] = await Promise.all([
      s.admin.from('customers').select('id').eq('id', input.customerId).eq('tenant_id', s.tenantId).maybeSingle(),
      s.admin.from('tenants').select('has_retail').eq('id', s.tenantId).maybeSingle(),
    ])
    if (customer.error || tenant.error || !tenant.data) return { ok: false, error: 'failed' }
    if (!customer.data) return { ok: false, error: 'not_found' }
    if (tenant.data.has_retail !== true) return { ok: true, sales: [] }
    return { ok: true, sales: await loadWishSaleChoices({ supabase: s.supabase, tenantId: s.tenantId, customerId: customer.data.id }) }
  } catch (e) {
    console.error('[clienteling] wish sales', e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}
