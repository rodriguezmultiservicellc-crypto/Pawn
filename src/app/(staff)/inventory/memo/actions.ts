'use server'

/**
 * Memo stock from vendors (patches/0325). Permission 'inventory.memo'
 * (memoContext) first, then the admin client calls the ONE writer of each
 * change: memo_start / memo_edit / memo_end. A sale ends a memo by itself
 * (the piece's status trigger writes the memo bill) — nothing here sells.
 */

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { memoContext } from '@/lib/inventory/memo-server'
import { MEMO_STAFF_END_KINDS, memoErrorCode, memoSkipReason, type MemoError, type MemoSkipReason, type MemoUndo } from '@/lib/inventory/memo'
import { RECEIPT_TERMS } from '@/lib/inventory/payables'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const UUID = z.string().uuid()
const dateOrNull = z
  .string()
  .trim()
  .transform((s) => (s === '' ? null : s))
  .refine((s) => s === null || ISO_DATE.test(s), 'date')
const notesOrNull = z
  .string()
  .trim()
  .max(500)
  .transform((s) => (s === '' ? null : s))
const MAX_PER_CALL = 500

function refresh(itemIds: string[] = []) {
  revalidatePath('/inventory/memo')
  revalidatePath('/inventory/receiving')
  for (const id of itemIds.slice(0, 20)) revalidatePath(`/inventory/${id}`)
}

// ── Mark pieces as memo ──────────────────────────────────────────────────────

const markSchema = z.object({
  vendorId: UUID,
  returnBy: dateOrNull,
  notes: notesOrNull,
  // Either named pieces (the piece page: one, with its agreed cost) …
  items: z.array(z.object({ itemId: UUID, cost: z.number().positive().max(1e9).optional() })).max(MAX_PER_CALL).optional(),
  // … or every in-stock piece whose typed supplier name is exactly this.
  supplierName: z.string().min(1).max(200).optional(),
})

export type MarkMemoResult =
  | { ok: true; marked: number; skipped: Array<{ sku: string | null; why: MemoSkipReason; status?: string }> }
  | { ok: false; error: MemoError | 'invalid' }

export async function markMemoAction(input: z.input<typeof markSchema>): Promise<MarkMemoResult> {
  const { tenantId, userId, admin } = await memoContext()
  const parsed = markSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  if (!v.items?.length === !v.supplierName) return { ok: false, error: 'invalid' }

  let items: Array<{ item_id: string; cost?: number }> = (v.items ?? []).map((i) => ({ item_id: i.itemId, cost: i.cost }))
  if (v.supplierName) {
    const { data, error } = await admin
      .from('inventory_items')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('source_vendor', v.supplierName)
      .eq('status', 'available')
      .is('memo_id', null)
      .is('deleted_at', null)
      .order('id')
      .limit(MAX_PER_CALL)
    if (error) return { ok: false, error: 'failed' }
    items = (data ?? []).map((r) => ({ item_id: r.id }))
    if (items.length === 0) return { ok: true, marked: 0, skipped: [] }
  }

  const { data, error } = await admin.rpc('memo_start', {
    p_tenant: tenantId,
    p_actor: userId,
    p_vendor: v.vendorId,
    p_items: items,
    p_return_by: v.returnBy as string, // NULL = no return-by date (the generated type says string)
    p_notes: v.notes as string,
  })
  if (error) return { ok: false, error: memoErrorCode(error.message) }
  const res = data as unknown as {
    marked: Array<{ item_id: string; sku: string | null; memo_id: string; cost: number }>
    skipped: Array<{ item_id: string; sku: string | null; why: string }>
  }
  if (res.marked.length > 0) {
    await logAudit({
      tenantId,
      userId,
      action: 'memo_start',
      tableName: 'inventory_memos',
      recordId: res.marked[0].memo_id,
      changes: {
        vendor_id: v.vendorId,
        return_by: v.returnBy,
        supplier_name: v.supplierName ?? null,
        pieces: res.marked.map((m) => ({ item_id: m.item_id, sku: m.sku, cost: m.cost })),
      },
    })
  }
  refresh(res.marked.map((m) => m.item_id))
  return {
    ok: true,
    marked: res.marked.length,
    skipped: res.skipped.map((s) => ({
      sku: s.sku,
      why: memoSkipReason(s.why),
      status: s.why.startsWith('status_') ? s.why.slice('status_'.length) : undefined,
    })),
  }
}

// ── Change an open memo ──────────────────────────────────────────────────────

const editSchema = z.object({
  memoId: UUID,
  itemId: UUID,
  cost: z.number().positive().max(1e9),
  returnBy: dateOrNull,
  notes: notesOrNull,
})

export type MemoActionResult = { ok: true; undo?: MemoUndo } | { ok: false; error: MemoError | 'invalid' }

export async function editMemoAction(input: z.input<typeof editSchema>): Promise<MemoActionResult> {
  const { tenantId, userId, admin } = await memoContext()
  const parsed = editSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const { data, error } = await admin.rpc('memo_edit', {
    p_tenant: tenantId,
    p_actor: userId,
    p_memo: v.memoId,
    p_cost: v.cost,
    p_return_by: v.returnBy as string, // NULL = no return-by date (the generated type says string)
    p_notes: v.notes as string,
  })
  if (error) return { ok: false, error: memoErrorCode(error.message) }
  await logAudit({ tenantId, userId, action: 'memo_edit', tableName: 'inventory_memos', recordId: v.memoId, changes: data as Record<string, unknown> })
  refresh([v.itemId])
  const editId = (data as { edit_id?: string } | null)?.edit_id
  return editId ? { ok: true, undo: { kind: 'edit', editId } } : { ok: true }
}

// ── End an open memo: returned / bought / cancelled ──────────────────────────

const endSchema = z.object({
  memoId: UUID,
  itemId: UUID,
  kind: z.enum(MEMO_STAFF_END_KINDS),
  note: notesOrNull,
})

export type EndMemoResult = { ok: true; billId: string | null; undo: MemoUndo } | { ok: false; error: MemoError | 'invalid' }

export async function endMemoAction(input: z.input<typeof endSchema>): Promise<EndMemoResult> {
  const { tenantId, userId, admin } = await memoContext()
  const parsed = endSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const { data, error } = await admin.rpc('memo_end', {
    p_tenant: tenantId,
    p_actor: userId,
    p_memo: v.memoId,
    p_kind: v.kind,
    p_note: v.note as string,
  })
  if (error) return { ok: false, error: memoErrorCode(error.message) }
  const res = data as unknown as { item_id: string; sku: string | null; kind: string; bill_id: string | null; cost: number }
  await logAudit({ tenantId, userId, action: 'memo_end', tableName: 'inventory_memos', recordId: v.memoId, changes: { ...res, note: v.note } })
  refresh([v.itemId])
  return { ok: true, billId: res.bill_id, undo: { kind: 'end', memoId: v.memoId } }
}

// ── Undo (patches/0332): an end or a change, if nothing happened since ──────

const undoSchema = z.object({
  undo: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('end'), memoId: UUID }),
    z.object({ kind: z.literal('edit'), editId: UUID }),
  ]),
  itemId: UUID,
})

export async function undoMemoAction(input: z.input<typeof undoSchema>): Promise<MemoActionResult> {
  const { tenantId, userId, admin } = await memoContext()
  const parsed = undoSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const { undo, itemId } = parsed.data
  const { data, error } =
    undo.kind === 'end'
      ? await admin.rpc('memo_end_undo', { p_tenant: tenantId, p_actor: userId, p_memo: undo.memoId })
      : await admin.rpc('memo_edit_undo', { p_tenant: tenantId, p_actor: userId, p_edit: undo.editId })
  if (error) return { ok: false, error: memoErrorCode(error.message) }
  await logAudit({
    tenantId,
    userId,
    action: 'memo_undo',
    tableName: undo.kind === 'end' ? 'inventory_memos' : 'inventory_memo_edits',
    recordId: undo.kind === 'end' ? undo.memoId : undo.editId,
    changes: data as Record<string, unknown>,
  })
  refresh([itemId])
  return { ok: true }
}

// ── A vendor's terms for memo bills ──────────────────────────────────────────

const termsSchema = z
  .object({
    vendorId: UUID,
    terms: z.enum(RECEIPT_TERMS),
    netDays: z.number().int().min(1).max(365).nullable(),
  })
  .refine((v) => (v.terms === 'net') === (v.netDays != null))

export async function saveVendorMemoTermsAction(input: z.input<typeof termsSchema>): Promise<MemoActionResult> {
  const { tenantId, userId, admin } = await memoContext()
  const parsed = termsSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const { data: before } = await admin
    .from('vendors')
    .select('memo_terms, memo_net_days')
    .eq('tenant_id', tenantId)
    .eq('id', v.vendorId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!before) return { ok: false, error: 'memo_vendor_not_found' }
  const { error } = await admin
    .from('vendors')
    .update({ memo_terms: v.terms, memo_net_days: v.netDays, updated_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('id', v.vendorId)
  if (error) return { ok: false, error: 'failed' }
  await logAudit({
    tenantId,
    userId,
    action: 'vendor_memo_terms',
    tableName: 'vendors',
    recordId: v.vendorId,
    changes: { old: before, new: { memo_terms: v.terms, memo_net_days: v.netDays } },
  })
  refresh()
  return { ok: true }
}
