import 'server-only'

/**
 * Memo stock (patches/0325): reads for the Memo page and the piece's Memo
 * card. inventory_memos has RLS on with NO policy: read with the admin client
 * ONLY after requirePermission('inventory.memo') (memoContext), always
 * filtered by tenant_id (rule 8).
 */

import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { allRows, chunks } from '@/lib/reports/all-rows'
import type { MemoEndKind } from './memo'
import type { ReceiptTerms } from './payables'

type Admin = ReturnType<typeof createAdminClient>

export async function memoContext() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requirePermission(ctx.tenantId, 'inventory.memo')
  return { ctx, tenantId: ctx.tenantId, userId, admin: createAdminClient() }
}

export type OpenMemo = {
  id: string
  itemId: string
  sku: string | null
  description: string | null
  status: string
  reserved: boolean
  vendorId: string
  vendor: string
  cost: number
  returnBy: string | null
  notes: string | null
  startedAt: string
  /** The latest change not undone (patches/0332): its Undo. */
  lastEditId: string | null
}

type OpenRaw = {
  id: string
  item_id: string
  vendor_id: string
  cost: number | string
  return_by: string | null
  notes: string | null
  started_at: string
  item: { sku: string | null; description: string | null; status: string; reserved_order_id: string | null } | null
  vendor: { name: string } | null
}

/** Every OPEN memo of the store (or of one vendor), return-by first (no date last). Paged. */
export async function loadOpenMemos(admin: Admin, tenantId: string, vendorId?: string | null): Promise<OpenMemo[]> {
  const rows = await allRows<OpenRaw>('open_memos', (from, to) => {
    let q = admin
      .from('inventory_memos')
      .select(
        'id, item_id, vendor_id, cost, return_by, notes, started_at, item:inventory_items!inventory_memos_item_id_fkey(sku, description, status, reserved_order_id), vendor:vendors(name)',
      )
      .eq('tenant_id', tenantId)
      .is('ended_at', null)
    if (vendorId) q = q.eq('vendor_id', vendorId)
    return q.order('return_by', { ascending: true, nullsFirst: false }).order('id').range(from, to)
  })
  // The latest change not undone of each open memo (patches/0332).
  const lastEdit = new Map<string, string>()
  for (const ids of chunks(rows.map((r) => r.id))) {
    const { data, error } = await admin
      .from('inventory_memo_edits')
      .select('id, memo_id, edited_at')
      .eq('tenant_id', tenantId)
      .in('memo_id', ids)
      .is('undone_at', null)
      .order('edited_at', { ascending: false })
      .order('id', { ascending: false })
    if (error) throw new Error(`memo edits read: ${error.message}`)
    for (const e of data ?? []) if (!lastEdit.has(e.memo_id)) lastEdit.set(e.memo_id, e.id)
  }
  return rows.map((r) => ({
    id: r.id,
    lastEditId: lastEdit.get(r.id) ?? null,
    itemId: r.item_id,
    sku: r.item?.sku ?? null,
    description: r.item?.description ?? null,
    status: r.item?.status ?? 'available',
    reserved: !!r.item?.reserved_order_id,
    vendorId: r.vendor_id,
    vendor: r.vendor?.name ?? '—',
    cost: Number(r.cost),
    returnBy: r.return_by,
    notes: r.notes,
    startedAt: r.started_at,
  }))
}

export type ItemMemo = {
  id: string
  vendorId: string
  vendor: string
  cost: number
  returnBy: string | null
  notes: string | null
  startedAt: string
  startedHow: 'marked' | 'sale_undone' | 'undo'
  endedAt: string | null
  /** Taken back with Undo (patches/0332). */
  undoneAt: string | null
  endKind: MemoEndKind | null
  endNote: string | null
  billId: string | null
  billNumber: string | null
  saleId: string | null
}

/** A piece's memos, newest first (the open one, if any, is first). */
export async function loadItemMemos(admin: Admin, tenantId: string, itemId: string): Promise<ItemMemo[]> {
  const { data, error } = await admin
    .from('inventory_memos')
    .select(
      'id, vendor_id, cost, return_by, notes, started_at, started_how, ended_at, end_kind, end_note, undone_at, bill_id, sale_id, vendor:vendors(name), bill:inventory_receipts!inventory_memos_bill_id_fkey(receipt_number)',
    )
    .eq('tenant_id', tenantId)
    .eq('item_id', itemId)
    .order('started_at', { ascending: false })
    .limit(50)
  if (error) throw new Error(`memo read: ${error.message}`)
  type Raw = {
    id: string
    vendor_id: string
    cost: number | string
    return_by: string | null
    notes: string | null
    started_at: string
    started_how: string
    ended_at: string | null
    end_kind: string | null
    end_note: string | null
    undone_at: string | null
    bill_id: string | null
    sale_id: string | null
    vendor: { name: string } | null
    bill: { receipt_number: string } | null
  }
  return ((data ?? []) as unknown as Raw[]).map((r) => ({
    id: r.id,
    vendorId: r.vendor_id,
    vendor: r.vendor?.name ?? '—',
    cost: Number(r.cost),
    returnBy: r.return_by,
    notes: r.notes,
    startedAt: r.started_at,
    startedHow: r.started_how === 'sale_undone' || r.started_how === 'undo' ? r.started_how : 'marked',
    endedAt: r.ended_at,
    undoneAt: r.undone_at,
    endKind: (r.end_kind as MemoEndKind | null) ?? null,
    endNote: r.end_note,
    billId: r.bill_id,
    billNumber: r.bill?.receipt_number ?? null,
    saleId: r.sale_id,
  }))
}

export type RecentlyEndedMemo = {
  id: string
  itemId: string
  sku: string | null
  description: string | null
  vendor: string
  cost: number
  endKind: 'returned' | 'bought' | 'cancelled'
  endedAt: string
  billNumber: string | null
}

/** Memos staff ended (returned / bought / cancelled) in the last `days` days and
 *  not undone, newest first, at most 100: Memo stock's "Recently closed" with
 *  Undo (patches/0332). Whether one can still be undone is the database's call. */
export async function loadRecentlyEnded(admin: Admin, tenantId: string, vendorId?: string | null, days = 30): Promise<RecentlyEndedMemo[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  let q = admin
    .from('inventory_memos')
    .select(
      'id, item_id, cost, end_kind, ended_at, item:inventory_items!inventory_memos_item_id_fkey(sku, description), vendor:vendors(name), bill:inventory_receipts!inventory_memos_bill_id_fkey(receipt_number)',
    )
    .eq('tenant_id', tenantId)
    .in('end_kind', ['returned', 'bought', 'cancelled'])
    .is('undone_at', null)
    .gte('ended_at', since)
  if (vendorId) q = q.eq('vendor_id', vendorId)
  const { data, error } = await q.order('ended_at', { ascending: false }).limit(100)
  if (error) throw new Error(`recently ended memos: ${error.message}`)
  type Raw = {
    id: string
    item_id: string
    cost: number | string
    end_kind: 'returned' | 'bought' | 'cancelled'
    ended_at: string
    item: { sku: string | null; description: string | null } | null
    vendor: { name: string } | null
    bill: { receipt_number: string } | null
  }
  return ((data ?? []) as unknown as Raw[]).map((r) => ({
    id: r.id,
    itemId: r.item_id,
    sku: r.item?.sku ?? null,
    description: r.item?.description ?? null,
    vendor: r.vendor?.name ?? '—',
    cost: Number(r.cost),
    endKind: r.end_kind,
    endedAt: r.ended_at,
    billNumber: r.bill?.receipt_number ?? null,
  }))
}

/** The memo bill's piece (receipt page of a memo bill). */
export async function loadMemoOfBill(admin: Admin, tenantId: string, memoId: string) {
  const { data } = await admin
    .from('inventory_memos')
    .select('id, item_id, cost, end_kind, sale_id, item:inventory_items!inventory_memos_item_id_fkey(sku, description)')
    .eq('tenant_id', tenantId)
    .eq('id', memoId)
    .maybeSingle()
  if (!data) return null
  const item = (data as unknown as { item: { sku: string | null; description: string | null } | null }).item
  return {
    itemId: data.item_id,
    sku: item?.sku ?? null,
    description: item?.description ?? null,
    cost: Number(data.cost),
    endKind: data.end_kind as MemoEndKind | null,
    saleId: data.sale_id,
  }
}

export type MemoVendor = { id: string; name: string; isActive: boolean; terms: ReceiptTerms; netDays: number | null }

export async function loadMemoVendors(admin: Admin, tenantId: string): Promise<MemoVendor[]> {
  const { data, error } = await admin
    .from('vendors')
    .select('id, name, is_active, memo_terms, memo_net_days')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('name')
  if (error) throw new Error(`vendors read: ${error.message}`)
  return (data ?? []).map((v) => ({
    id: v.id,
    name: v.name,
    isActive: v.is_active,
    terms: v.memo_terms === 'net' ? 'net' : 'due_on_receipt',
    netDays: v.memo_net_days,
  }))
}

/**
 * The supplier names typed on pieces (inventory_items.source_vendor) with how
 * many of each are in stock and not on memo — the "mark a supplier's pieces"
 * picker. Paged over the store's pieces.
 */
export async function loadSupplierNames(admin: Admin, tenantId: string): Promise<Array<{ name: string; count: number }>> {
  const rows = await allRows<{ source_vendor: string | null }>('memo_supplier_names', (from, to) =>
    admin
      .from('inventory_items')
      .select('source_vendor')
      .eq('tenant_id', tenantId)
      .eq('status', 'available')
      .is('memo_id', null)
      .is('deleted_at', null)
      .is('consignor_id', null)
      .not('source_vendor', 'is', null)
      .order('id')
      .range(from, to),
  )
  const counts = new Map<string, number>()
  for (const r of rows) {
    // The exact stored text: marking matches it with eq, never a pattern.
    const name = r.source_vendor ?? ''
    if (name.trim()) counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name))
}

/** How many open memos are past their return-by date (shop's today). Null = could not be read. */
export async function countPastDueMemos(admin: Admin, tenantId: string, today: string): Promise<number | null> {
  const { count, error } = await admin
    .from('inventory_memos')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .is('ended_at', null)
    .lt('return_by', today)
  return error ? null : (count ?? 0)
}
