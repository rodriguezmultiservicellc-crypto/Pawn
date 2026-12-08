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
import { Constants } from '@/types/database'
import { cleanNumber, costGroup, RECEIPT_MAX_ITEMS, RECEIPT_PRICINGS, type Vendor } from '@/lib/inventory/receiving'
import { receivingContext } from '@/lib/inventory/receiving-server'
import { isValidPurity, purityForInventory, purityScaleOf } from '@/lib/spot-prices/purity'
import { PAYMENT_METHODS, RECEIPT_TERMS, dueDateFor } from '@/lib/inventory/payables'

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
})
export type ReceiveInput = z.input<typeof receiptSchema>

export type ReceiveError =
  | 'invalid'
  | 'purity'
  | 'tooMany'
  | 'vendor'
  | 'failed'
  | `group:${number}:${string}`

export type ReceiveResult = { ok: true; receiptId: string } | { ok: false; error: ReceiveError }

/** Known refusals from inventory_receipt_create → the screen's errors. */
const DB_ERRORS: Record<string, ReceiveError> = {
  receipt_vendor_not_found: 'vendor',
  receipt_vendor_inactive: 'vendor',
}

export async function receiveInventoryAction(input: ReceiveInput): Promise<ReceiveResult> {
  const { tenantId, userId, admin } = await receivingContext()
  const parsed = receiptSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const r = parsed.data
  if (r.terms === 'net' && r.netDays == null) return { ok: false, error: 'invalid' }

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

  const { data, error } = await admin.rpc('inventory_receipt_create', {
    p_tenant_id: tenantId,
    p_actor: userId,
    p_receipt: {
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
    },
  })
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
    },
  })
  revalidatePath('/inventory')
  revalidatePath('/inventory/receiving')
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
