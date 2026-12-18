'use server'

import { voidReasonOptionalAt } from '@/lib/voids/reason-server'
import { voidReasonOrDefault } from '@/lib/voids/reason'

/**
 * Receiving inventory from a vendor (patches/0140). 'inventory.receiving'
 * (receivingContext) — guard first, admin client second (rule 10).
 *
 * The browser sends what was typed; the server prices every group again
 * with costGroup() and sends THOSE costs, and inventory_receipt_create()
 * checks them once more and writes the receipt, its groups and every item
 * in one transaction.
 */

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { logAudit } from '@/lib/audit'
import { hasPermission } from '@/lib/supabase/guards'
import { Constants } from '@/types/database'
import { cleanNumber, costGroup, RECEIPT_MAX_ITEMS, RECEIPT_PRICINGS, type Vendor } from '@/lib/inventory/receiving'
import { receivingContext } from '@/lib/inventory/receiving-server'
import { isValidPurity, purityForInventory, purityFromWords, purityScaleOf } from '@/lib/spot-prices/purity'
import { PAYMENT_METHODS, RECEIPT_TERMS, dueDateFor } from '@/lib/inventory/payables'
import { escapeIlikeLiteral } from '@/lib/tenant-resolver'
import { customerPrice } from '@/lib/supplier-catalog/pricing'
import { lookupQgoldPublic } from '@/lib/supplier-catalog/qgold-public'
import { receivingDraftFromCatalog, type ReceivingDraft } from '@/lib/supplier-catalog/to-inventory'
import { copySupplierPictures } from '@/lib/supplier-catalog/copy-images-server'

const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === '' ? null : s))

// ── Vendors ──────────────────────────────────────────────────────────────────

const vendorSchema = z.object({
  name: z.string().trim().min(1).max(120),
  contact_name: opt(120),
  phone: opt(40),
  email: opt(200),
  notes: opt(2000),
})
export type VendorInput = z.input<typeof vendorSchema>

export type VendorResult = { ok: true; vendor: Vendor } | { ok: false; error: 'invalid' | 'duplicate' | 'failed' }

export async function saveVendorAction(id: string | null, input: VendorInput): Promise<VendorResult> {
  const { tenantId, userId, admin } = await receivingContext()
  const parsed = vendorSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const v = parsed.data
  const cols = 'id, name, contact_name, phone, email, notes, is_active'

  const { data, error } = id
    ? await admin
        .from('vendors')
        .update({ ...v, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('tenant_id', tenantId)
        .is('deleted_at', null)
        .select(cols)
        .single()
    : await admin
        .from('vendors')
        .insert({ ...v, tenant_id: tenantId, created_by: userId })
        .select(cols)
        .single()
  if (error || !data) return { ok: false, error: error?.code === '23505' ? 'duplicate' : 'failed' }

  await logAudit({
    tenantId,
    userId,
    action: id ? 'update' : 'create',
    tableName: 'vendors',
    recordId: data.id,
    changes: v,
  })
  revalidatePath('/inventory/receiving/vendors')
  return { ok: true, vendor: data }
}

export async function setVendorActiveAction(id: string, active: boolean): Promise<{ ok: boolean }> {
  const { tenantId, userId, admin } = await receivingContext()
  const { error } = await admin
    .from('vendors')
    .update({ is_active: active, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
  if (error) return { ok: false }
  await logAudit({ tenantId, userId, action: 'update', tableName: 'vendors', recordId: id, changes: { is_active: active } })
  revalidatePath('/inventory/receiving/vendors')
  return { ok: true }
}

// ── Receive ──────────────────────────────────────────────────────────────────

const pieceSchema = z.object({
  description: z.string().max(500),
  category: z.enum(Constants.public.Enums.inventory_category),
  weight: z.string().max(20),
  qty: z.string().max(5),
  listPrice: z.string().max(20),
})
const groupSchema = z.object({
  pricing: z.enum(RECEIPT_PRICINGS),
  rate: z.string().max(20),
  groupGrams: z.string().max(20),
  metal: z.union([z.literal(''), z.enum(Constants.public.Enums.metal_type)]),
  karat: z.string().max(10),
  label: z.string().max(200),
  pieces: z.array(pieceSchema).min(1).max(RECEIPT_MAX_ITEMS),
  // A supplier item's pictures (Add by item number): copied onto the group's
  // pieces after the receipt is written. Only Quality Gold's image server is
  // ever fetched (copyableImageUrl).
  imageUrls: z.array(z.string().max(1000)).max(10).optional(),
})
const receiptSchema = z.object({
  vendorId: z.string().uuid(),
  invoiceNumber: z.string().trim().max(80),
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  notes: z.string().trim().max(2000),
  groups: z.array(groupSchema).min(1).max(50),
  terms: z.enum(RECEIPT_TERMS),
  netDays: z.number().int().min(1).max(365).nullable(),
  /** Paid in full at the counter (patches/0141); null = owed. */
  payNow: z
    .object({
      method: z.enum(PAYMENT_METHODS),
      reference: z.string().trim().max(80),
      fromDrawer: z.boolean(),
    })
    .nullable(),
  /** Received ON MEMO (patches/0328): owes nothing now, every piece on memo. Needs 'inventory.memo'. */
  onMemo: z.boolean().optional(),
  memoReturnBy: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional(),
})
export type ReceiveInput = z.input<typeof receiptSchema>

export type ReceiveError =
  | 'invalid'
  | 'purity'
  | 'tooMany'
  | 'vendor'
  | 'memoNoCost'
  | 'failed'
  | `group:${number}:${string}`

export type ReceiveResult = { ok: true; receiptId: string } | { ok: false; error: ReceiveError }

/** Known refusals from inventory_receipt_create → the screen's errors. */
const DB_ERRORS: Record<string, ReceiveError> = {
  receipt_vendor_not_found: 'vendor',
  receipt_vendor_inactive: 'vendor',
  memo_receipt_piece: 'memoNoCost',
  memo_vendor_not_found: 'vendor',
}

export async function receiveInventoryAction(input: ReceiveInput): Promise<ReceiveResult> {
  const { tenantId, userId, admin } = await receivingContext()
  const parsed = receiptSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const r = parsed.data
  if (r.terms === 'net' && r.netDays == null) return { ok: false, error: 'invalid' }
  // On memo: the memo permission too, and never paid at the counter.
  const onMemo = r.onMemo === true
  if (onMemo && (r.payNow || !(await hasPermission(tenantId, 'inventory.memo')))) return { ok: false, error: 'invalid' }

  const lines = []
  let count = 0
  for (let g = 0; g < r.groups.length; g++) {
    const group = r.groups[g]
    const metal = group.metal || null
    // Purity follows the metal (rule 31): checked here, stored as inventory
    // keeps it ("14K", "925").
    if (group.karat.trim() !== '' && (!purityScaleOf(metal) || !isValidPurity(metal, group.karat))) {
      return { ok: false, error: 'purity' }
    }
    const karat = group.karat.trim() === '' ? null : purityForInventory(metal, group.karat)
    const costed = costGroup(group)
    if (!costed.ok) return { ok: false, error: `group:${g}:${costed.error}` }
    count += costed.items.length
    if (count > RECEIPT_MAX_ITEMS) return { ok: false, error: 'tooMany' }
    lines.push({
      pricing: group.pricing,
      // The plain number costGroup read ("$70.00" → "70.00", "800 g" → "800").
      rate: cleanNumber(group.rate),
      group_grams: group.pricing === 'group_gram' ? cleanNumber(group.groupGrams) : null,
      label: group.label.trim() || null,
      items: costed.items.map((it) => ({
        description: it.description,
        category: it.category,
        metal,
        karat,
        weight_grams: it.weightGrams,
        cost: it.cost,
        list_price: it.listPrice,
      })),
    })
  }

  const payload = {
    vendor_id: r.vendorId,
    invoice_number: r.invoiceNumber,
    received_on: r.receivedOn,
    notes: r.notes,
    terms: r.terms,
    net_days: r.terms === 'net' ? r.netDays : null,
    payment: r.payNow
      ? {
          method: r.payNow.method,
          reference: r.payNow.reference,
          // Only cash can come out of the register drawer.
          from_drawer: r.payNow.method === 'cash' && r.payNow.fromDrawer,
          paid_on: r.receivedOn,
        }
      : null,
    lines,
  }
  const { data, error } = onMemo
    ? await admin.rpc('inventory_receipt_create_memo', {
        p_tenant_id: tenantId,
        p_actor: userId,
        p_receipt: payload,
        p_return_by: (r.memoReturnBy || null) as string, // NULL = no return-by date
      })
    : await admin.rpc('inventory_receipt_create', { p_tenant_id: tenantId, p_actor: userId, p_receipt: payload })
  if (error || !data) {
    const code = Object.keys(DB_ERRORS).find((k) => error?.message.includes(k))
    if (!code) console.error('[receiving] receipt_create failed', error?.message)
    return { ok: false, error: code ? DB_ERRORS[code] : 'failed' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'create',
    tableName: 'inventory_receipts',
    recordId: data,
    changes: {
      vendor_id: r.vendorId,
      invoice_number: r.invoiceNumber || null,
      items: count,
      terms: r.terms,
      net_days: r.netDays,
      paid_now: r.payNow ? r.payNow.method : null,
      on_memo: onMemo,
      memo_return_by: onMemo ? r.memoReturnBy || null : null,
    },
  })
  // Supplier pictures → the pieces of their group (receipt lines keep the
  // groups' order in `position`).
  const withPictures = r.groups.map((g, i) => ({ i, urls: g.imageUrls ?? [] })).filter((g) => g.urls.length > 0)
  if (withPictures.length > 0) {
    const { data: recLines } = await admin
      .from('inventory_receipt_lines')
      .select('id, position')
      .eq('tenant_id', tenantId)
      .eq('receipt_id', data)
      .order('position')
    for (const g of withPictures) {
      const line = recLines?.[g.i]
      if (!line) continue
      const { data: items } = await admin
        .from('inventory_items')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('receipt_line_id', line.id)
      await copySupplierPictures({ tenantId, userId, itemIds: (items ?? []).map((x) => x.id), urls: g.urls })
    }
  }

  revalidatePath('/inventory')
  revalidatePath('/inventory/receiving')
  if (onMemo) revalidatePath('/inventory/memo')
  return { ok: true, receiptId: data }
}

// ── What is owed to vendors (patches/0141) ──────────────────────────────────

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const paymentSchema = z.object({
  vendorId: z.string().uuid(),
  paidOn: z.string().regex(ISO_DATE),
  amount: z.number().positive().max(1e12),
  method: z.enum(PAYMENT_METHODS),
  reference: z.string().trim().max(80),
  fromDrawer: z.boolean(),
  notes: z.string().trim().max(2000),
  allocations: z
    .array(z.object({ receiptId: z.string().uuid(), amount: z.number().positive().max(1e12) }))
    .min(1)
    .max(200),
})
export type VendorPaymentInput = z.input<typeof paymentSchema>

export type PaymentError = 'invalid' | 'mismatch' | 'moreThanOwed' | 'invoice' | 'failed'

const PAYMENT_DB_ERRORS: Record<string, PaymentError> = {
  payment_more_than_owed: 'moreThanOwed',
  payment_allocations_mismatch: 'mismatch',
  payment_invoice_not_found: 'invoice',
  payment_vendor_not_found: 'invoice',
}

const toCents = (n: number) => Math.round(n * 100)

/** Pay one or more of a vendor's invoices. The database checks every
 *  allocation against what is left on its invoice. */
export async function recordVendorPaymentAction(
  input: VendorPaymentInput,
): Promise<{ ok: true; paymentId: string } | { ok: false; error: PaymentError }> {
  const { tenantId, userId, admin } = await receivingContext()
  const parsed = paymentSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const p = parsed.data
  // Whole cents, and the invoices add up to the payment.
  const total = p.allocations.reduce((s, a) => s + toCents(a.amount), 0)
  if (total !== toCents(p.amount)) return { ok: false, error: 'mismatch' }

  const { data, error } = await admin.rpc('vendor_payment_record', {
    p_tenant_id: tenantId,
    p_actor: userId,
    p_payment: {
      vendor_id: p.vendorId,
      paid_on: p.paidOn,
      amount: toCents(p.amount) / 100,
      method: p.method,
      reference: p.reference,
      // Only cash can come out of the register drawer.
      from_drawer: p.method === 'cash' && p.fromDrawer,
      notes: p.notes,
      allocations: p.allocations.map((a) => ({ receipt_id: a.receiptId, amount: toCents(a.amount) / 100 })),
    },
  })
  if (error || !data) {
    const code = Object.keys(PAYMENT_DB_ERRORS).find((k) => error?.message.includes(k))
    if (!code) console.error('[receiving] vendor_payment_record failed', error?.message)
    return { ok: false, error: code ? PAYMENT_DB_ERRORS[code] : 'failed' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'create',
    tableName: 'vendor_payments',
    recordId: data,
    changes: { vendor_id: p.vendorId, amount: p.amount, method: p.method, invoices: p.allocations.length },
  })
  revalidatePath('/inventory/receiving')
  return { ok: true, paymentId: data }
}

/** A payment entered by mistake: voided with a reason, never deleted. Its
 *  invoices are owed again. */
export async function voidVendorPaymentAction(paymentId: string, typed: string): Promise<{ ok: boolean }> {
  const { tenantId, userId, admin } = await receivingContext()
  // Settings > General / 'settings.void_without_reason' (patches/0208).
  const reason = voidReasonOrDefault(String(typed ?? '').slice(0, 500), await voidReasonOptionalAt(tenantId)) ?? ''
  if (!z.string().uuid().safeParse(paymentId).success || reason.trim() === '' || reason.length > 500) {
    return { ok: false }
  }
  const { error } = await admin.rpc('vendor_payment_void', {
    p_tenant_id: tenantId,
    p_payment_id: paymentId,
    p_reason: reason.trim(),
    p_actor: userId,
  })
  if (error) {
    console.error('[receiving] vendor_payment_void failed', error.message)
    return { ok: false }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'vendor_payments',
    recordId: paymentId,
    changes: { voided: true, reason: reason.trim() },
  })
  revalidatePath('/inventory/receiving')
  return { ok: true }
}

/** Change an invoice's terms (and so its due date). Money is not touched. */
export async function setReceiptTermsAction(
  receiptId: string,
  terms: (typeof RECEIPT_TERMS)[number],
  netDays: number | null,
): Promise<{ ok: boolean }> {
  const { tenantId, userId, admin } = await receivingContext()
  const ok =
    z.string().uuid().safeParse(receiptId).success &&
    (RECEIPT_TERMS as readonly string[]).includes(terms) &&
    (terms !== 'net' || (netDays != null && Number.isInteger(netDays) && netDays >= 1 && netDays <= 365))
  if (!ok) return { ok: false }
  const { data: rec } = await admin
    .from('inventory_receipts')
    .select('received_on, terms, net_days, due_on')
    .eq('tenant_id', tenantId)
    .eq('id', receiptId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!rec) return { ok: false }
  const days = terms === 'net' ? netDays : null
  const dueOn = dueDateFor(rec.received_on, terms, days)
  const { error } = await admin
    .from('inventory_receipts')
    .update({ terms, net_days: days, due_on: dueOn })
    .eq('tenant_id', tenantId)
    .eq('id', receiptId)
  if (error) return { ok: false }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'inventory_receipts',
    recordId: receiptId,
    changes: {
      from: { terms: rec.terms, net_days: rec.net_days, due_on: rec.due_on },
      to: { terms, net_days: days, due_on: dueOn },
    },
  })
  revalidatePath('/inventory/receiving')
  return { ok: true }
}

// ── Add by item number (Eddy, 2026-12-09: "there should be a place to import
//    from item number") ─────────────────────────────────────────────────────

export type ReceivingItemResult =
  | { ok: true; draft: ReceivingDraft; from: 'catalog' | 'quality_gold'; hasCost: boolean }
  | { ok: false; error: 'bad_style' | 'not_found' | 'unavailable' }

/**
 * A supplier item number → one per-piece group for the receipt. The store's
 * supplier catalog first (the vendor picked first, then any); not there and
 * the store has a Quality Gold connection → that ONE item from Quality Gold's
 * public page (rule 60; no login, nothing saved, no cost — the clerk types
 * it). 'inventory.receiving' (receivingContext): it only reads.
 */
export async function receivingItemByNumberAction(rawStyle: string, vendorId: string | null): Promise<ReceivingItemResult> {
  const { tenantId, admin } = await receivingContext()
  const style = String(rawStyle ?? '').trim().slice(0, 80)
  if (!style || /[\s,()]/.test(style)) return { ok: false, error: 'bad_style' }

  const { data: conns } = await admin
    .from('supplier_connections')
    .select('id, supplier, vendor_id, markup_pct, vendor:vendors(name)')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .eq('is_active', true)
  const connections = conns ?? []
  const nameOf = (c: (typeof connections)[number]) =>
    c.supplier === 'quality_gold' ? 'Quality Gold' : ((c.vendor as { name: string } | null)?.name ?? '')
  const purityOf = (metal: string, raw: string | null) => purityFromWords(metal, raw)

  if (connections.length > 0) {
    // Exactly this number, else its sized version ("QR7649" → "QR7649-6"),
    // as the Quality Gold lookup does (qgoldSearchHit).
    const find = (pattern: string) =>
      admin
        .from('supplier_catalog_items')
        .select('connection_id, style_number, description, category, metal, karat, weight_grams, cost, image_urls')
        .eq('tenant_id', tenantId)
        .in('connection_id', connections.map((c) => c.id))
        .ilike('style_number', pattern)
        .order('style_number')
        .limit(10)
    const exact = (await find(escapeIlikeLiteral(style))).data ?? []
    const list = exact.length > 0 ? exact : ((await find(`${escapeIlikeLiteral(style)}-%`)).data ?? [])
    const preferred =
      list.find((h) => connections.find((c) => c.id === h.connection_id)?.vendor_id === vendorId) ?? list[0]
    if (preferred) {
      const conn = connections.find((c) => c.id === preferred.connection_id)!
      const cost = preferred.cost == null ? null : Number(preferred.cost)
      return {
        ok: true,
        from: 'catalog',
        hasCost: cost != null,
        draft: receivingDraftFromCatalog(
          {
            style_number: preferred.style_number,
            description: preferred.description,
            category: preferred.category,
            metal: preferred.metal,
            karat: preferred.karat,
            weight_grams: preferred.weight_grams == null ? null : Number(preferred.weight_grams),
            cost,
            image_urls: preferred.image_urls ?? [],
          },
          { supplierName: nameOf(conn), price: customerPrice(cost, Number(conn.markup_pct)), purityOf },
        ),
      }
    }
  }

  const qg = connections.find((c) => c.supplier === 'quality_gold')
  if (!qg) return { ok: false, error: 'not_found' }
  const found = await lookupQgoldPublic(style)
  if (!found.ok) return { ok: false, error: found.error === 'bad_style' ? 'bad_style' : found.error }
  const r = found.row
  return {
    ok: true,
    from: 'quality_gold',
    hasCost: r.cost != null,
    draft: receivingDraftFromCatalog(r, { supplierName: 'Quality Gold', price: customerPrice(r.cost, Number(qg.markup_pct)), purityOf }),
  }
}

// ── Void a receipt (patches/0220; Eddy, 2026-12-09) ─────────────────────────

export type VoidReceiptError = 'invalid' | 'reason' | 'paid' | 'moved' | 'already' | 'failed'

/**
 * inventory_receipt_void(): only while nothing is paid on it and every piece
 * on it is still in stock; its live pieces are removed (entered in error) and
 * it owes nothing. 'inventory.receiving' (receivingContext). The reason
 * follows the shop's "voids need a reason" switch (rule 59).
 */
export async function voidReceiptAction(
  receiptId: string,
  rawReason: string,
): Promise<{ ok: true; removed: number } | { ok: false; error: VoidReceiptError; count?: number }> {
  const { tenantId, userId, admin } = await receivingContext()
  if (!z.string().uuid().safeParse(receiptId).success) return { ok: false, error: 'invalid' }
  const reason = voidReasonOrDefault(rawReason, await voidReasonOptionalAt(tenantId))
  if (!reason) return { ok: false, error: 'reason' }

  const { data, error } = await admin.rpc('inventory_receipt_void', {
    p_tenant_id: tenantId,
    p_actor: userId,
    p_receipt_id: receiptId,
    p_reason: reason.slice(0, 500),
  })
  if (error) {
    const m = error.message
    const moved = /receipt_void_items_moved:(\d+)/.exec(m)
    if (moved) return { ok: false, error: 'moved', count: Number(moved[1]) }
    if (m.includes('receipt_void_paid')) return { ok: false, error: 'paid' }
    if (m.includes('receipt_already_voided')) return { ok: false, error: 'already' }
    console.error('[receiving] void', m)
    return { ok: false, error: 'failed' }
  }
  const d = (data ?? {}) as { receipt_number?: string; pieces_removed?: number; total?: number }
  await logAudit({
    tenantId,
    userId,
    action: 'void',
    tableName: 'inventory_receipts',
    recordId: receiptId,
    changes: { reason, receipt_number: d.receipt_number, pieces_removed: d.pieces_removed, total: d.total },
  })
  revalidatePath('/inventory')
  revalidatePath('/inventory/receiving')
  revalidatePath(`/inventory/receiving/${receiptId}`)
  return { ok: true, removed: d.pieces_removed ?? 0 }
}
