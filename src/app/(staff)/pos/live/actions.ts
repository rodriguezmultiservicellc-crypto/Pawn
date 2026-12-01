'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { resolveScan } from '@/lib/labels/resolve'
import { SALE_STAFF_ROLES } from '@/app/(staff)/pos/sales/new/sale-core'
import { liveHoldSchema, type LiveHoldError, type LiveHoldInput } from '@/lib/store/live'
import { holdLiveItem } from '@/lib/store/live-orders'
import { releaseOrder } from '@/lib/store/orders'

async function guard() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { supabase, userId } = await requireRoleInTenant(ctx.tenantId, SALE_STAFF_ROLES)
  return { tenantId: ctx.tenantId, userId, supabase }
}

export type LiveItem = {
  id: string
  sku: string
  description: string
  listPrice: number | null
  /** Sellable now: available and not held for an order. */
  available: boolean
  status: string
  reserved: boolean
}

/** A scanned / typed tag → the piece (any status, so the clerk sees why not). */
export async function lookupLiveItemAction(code: string): Promise<{ ok: true; item: LiveItem } | { ok: false; error: 'not_found' }> {
  const { tenantId, supabase } = await guard()
  const hit = await resolveScan(supabase, tenantId, code.slice(0, 80))
  if (hit.kind !== 'inventory') return { ok: false, error: 'not_found' }
  const { data: row } = await supabase
    .from('inventory_items')
    .select('reserved_order_id')
    .eq('tenant_id', tenantId)
    .eq('id', hit.id)
    .maybeSingle()
  const reserved = !!row?.reserved_order_id
  return {
    ok: true,
    item: {
      id: hit.id,
      sku: hit.sku,
      description: hit.description,
      listPrice: hit.list_price,
      available: hit.status === 'available' && !reserved,
      status: hit.status,
      reserved,
    },
  }
}

export async function holdLiveItemAction(
  input: LiveHoldInput,
): Promise<{ ok: true; orderNumber: string; joined: boolean; handle: string } | { ok: false; error: LiveHoldError }> {
  const { tenantId, userId } = await guard()
  const parsed = liveHoldSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.some((i) => i.path[0] === 'handle') ? 'bad_handle' : 'generic' }
  }
  const v = parsed.data
  const r = await holdLiveItem({ tenantId, userId, itemId: v.itemId, handle: v.handle, price: v.price })
  if (!r.ok) return r
  await logAudit({
    tenantId,
    userId,
    action: 'live_hold',
    tableName: 'online_orders',
    recordId: r.orderId,
    changes: { order_number: r.orderNumber, handle: v.handle, inventory_item_id: v.itemId, price: v.price, joined: r.joined },
  })
  revalidatePath('/pos/live')
  return { ok: true, orderNumber: r.orderNumber, joined: r.joined, handle: v.handle }
}

/** Give the pieces of an unpaid live hold back to stock. */
export async function releaseLiveHoldAction(orderId: string): Promise<{ ok: boolean }> {
  const { tenantId, userId } = await guard()
  const { data: o } = await createAdminClient()
    .from('online_orders')
    .select('id, source, status')
    .eq('tenant_id', tenantId)
    .eq('id', orderId)
    .maybeSingle()
  if (!o || o.source !== 'live' || o.status !== 'pending_payment') return { ok: false }
  const ok = await releaseOrder(tenantId, o.id, 'cancelled')
  if (ok) {
    await logAudit({
      tenantId,
      userId,
      action: 'online_order_release',
      tableName: 'online_orders',
      recordId: o.id,
      changes: { via: 'live_sale', reason: 'released_by_staff' },
    })
  }
  revalidatePath('/pos/live')
  return { ok }
}
