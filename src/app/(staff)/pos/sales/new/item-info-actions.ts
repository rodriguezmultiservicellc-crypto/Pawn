'use server'

/**
 * The magnifier on a New sale line (Eddy, 2026-12-03): what the shop knows
 * about the piece before selling it. Only async functions are exported — a
 * 'use server' module that exports anything else breaks in production.
 */

import { getCtx } from '@/lib/supabase/ctx'
import { requireStaff } from '@/lib/supabase/guards'
import { matchKey } from '@/lib/pos/quick-sale'
import { toMoney } from '@/lib/pos/cart'
import type { CartItemInfo } from '@/lib/pos/item-info'
import { INVENTORY_PHOTOS_BUCKET, getSignedUrl } from '@/lib/supabase/storage'

export async function cartItemInfoAction(itemId: string): Promise<CartItemInfo | { error: 'not_found' }> {
  const id = String(itemId ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: 'not_found' }
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { error: 'not_found' }
  const { supabase } = await requireStaff(ctx.tenantId)
  const tenantId = ctx.tenantId

  const { data: item } = await supabase
    .from('inventory_items')
    .select('id, sku, description, category, acquired_cost, cost_basis, list_price, created_at, source, source_vendor, status')
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
  if (!item) return { error: 'not_found' }

  // Every earlier sale line of this piece (a piece sold, returned, and back
  // on the shelf shows here), and the other units of the same product.
  const [{ data: sold }, { data: same }] = await Promise.all([
    supabase
      .from('sale_items')
      .select('unit_price, returned_qty, sale:sales!inner(id, sale_number, status, completed_at, created_at)')
      .eq('tenant_id', tenantId)
      .eq('inventory_item_id', id)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('inventory_items')
      .select('id, description')
      .eq('tenant_id', tenantId)
      .eq('category', item.category)
      .eq('status', 'available')
      .is('deleted_at', null)
      .limit(1000),
  ])

  const key = matchKey(item.description)
  const showCost = ctx.can('pos.see_cost')
  type SoldRow = {
    unit_price: number | string
    returned_qty: number | string | null
    sale: { id: string; sale_number: string | null; status: string; completed_at: string | null; created_at: string }
  }

  return {
    sku: item.sku,
    description: item.description,
    cost: showCost ? toMoney(item.acquired_cost ?? item.cost_basis ?? 0) : null,
    listPrice: item.list_price == null ? null : toMoney(item.list_price),
    addedAt: item.created_at,
    source: item.source,
    vendor: item.source_vendor ?? null,
    status: item.status,
    sales: ((sold ?? []) as unknown as SoldRow[]).map((s) => ({
      saleId: s.sale.id,
      saleNumber: s.sale.sale_number ?? '',
      status: s.sale.status,
      at: s.sale.completed_at ?? s.sale.created_at,
      price: toMoney(s.unit_price),
      returned: toMoney(s.returned_qty ?? 0) > 0,
    })),
    inStock: (same ?? []).filter((r) => matchKey(r.description) === key).length,
  }
}

/**
 * The photos of a piece on a New sale line (Eddy, 2026-12-17): main photo
 * first, then the rest in their order, each a 1-hour signed link (rule 12).
 * The person's own sign-in reads the rows (RLS as on the item page). A
 * failed read = no photos, never an error on the sale.
 */
export async function cartItemPhotosAction(
  itemId: string,
): Promise<Array<{ id: string; url: string }>> {
  const id = String(itemId ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return []
  const ctx = await getCtx()
  if (!ctx?.tenantId) return []
  const { supabase } = await requireStaff(ctx.tenantId)

  const { data, error } = await supabase
    .from('inventory_item_photos')
    .select('id, storage_path')
    .eq('tenant_id', ctx.tenantId)
    .eq('item_id', id)
    .is('deleted_at', null)
    .order('is_primary', { ascending: false })
    .order('position', { ascending: true })
    .limit(12)
  if (error) {
    console.error('[pos.cart] photos read failed', error.message)
    return []
  }
  const out = await Promise.all(
    (data ?? []).map(async (p) => {
      const url = await getSignedUrl({ bucket: INVENTORY_PHOTOS_BUCKET, path: p.storage_path, ttlSeconds: 3600 }).catch(
        () => null,
      )
      return url ? { id: p.id, url } : null
    }),
  )
  return out.filter((p): p is { id: string; url: string } => p != null)
}
