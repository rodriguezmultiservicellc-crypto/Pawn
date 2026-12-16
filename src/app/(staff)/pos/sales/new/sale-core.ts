import 'server-only'
import { customerAlertGate, markOverrideUsed } from '@/lib/customers/alerts-server'

import { redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { saleCreateSchema, taxExemptionOf, type SaleCreateInput, type SaleItemInput } from '@/lib/validations/pos'
import { logAudit } from '@/lib/audit'
import { posErrorKey, saleCreate, type SaleLineInput } from '@/lib/pos/money'
import { requireOpenRegister } from '@/lib/pos/registers-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { isStoreCreditEnabled, redeemOnSale } from '@/lib/store-credit/events'
import { moneyCents } from '@/lib/pos/cash-change'
import { autoAssignSalesperson } from '@/lib/clienteling/assign-server'
import { kickChannelOutbox } from '@/lib/channels/outbox-server'
import { after } from 'next/server'

/**
 * The New sale counter's shared steps, used by Charge (actions.ts — cash and
 * card machine) and Charge on the card reader (reader-actions.ts). NOT a
 * 'use server' module: these are helpers, not callable actions.
 */

export type IncomingItem = {
  inventory_item_id: string | null
  description: string
  quantity: string
  unit_price: string
  line_discount: string
  position: string
}

export function readItems(fd: FormData): IncomingItem[] {
  const countRaw = fd.get('items_count')
  const count = Math.max(0, Math.min(200, parseInt(String(countRaw ?? '0'), 10) || 0))
  const out: IncomingItem[] = []
  for (let i = 0; i < count; i++) {
    out.push({
      inventory_item_id: (fd.get(`item_${i}_inventory_item_id`) as string | null) || null,
      description: String(fd.get(`item_${i}_description`) ?? ''),
      quantity: String(fd.get(`item_${i}_quantity`) ?? '1'),
      unit_price: String(fd.get(`item_${i}_unit_price`) ?? '0'),
      line_discount: String(fd.get(`item_${i}_line_discount`) ?? '0'),
      position: String(i),
    })
  }
  return out
}

export type CounterContext = {
  supabase: SupabaseClient<Database>
  userId: string
  tenantId: string
  registerSessionId: string
}

/** Signed in, retail on, 'pos.sell', and an open register — or the reason not. */
export async function counterContext(): Promise<{ ok: true; c: CounterContext } | { ok: false; error: string }> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId

  const { data: tenant } = await ctx.supabase.from('tenants').select('has_retail').eq('id', tenantId).maybeSingle()
  if (!tenant?.has_retail) return { ok: false, error: 'notAuthorized' }

  const { supabase, userId } = await requirePermission(tenantId, 'pos.sell')

  // Sales must be tied to the open session of the register that takes POS
  // money (patches/0189).
  const open = await requireOpenRegister(tenantId, 'pos')
  if (!open.ok) return { ok: false, error: 'noOpenSession' }

  return { ok: true, c: { supabase, userId, tenantId, registerSessionId: open.sessionId } }
}

/** The retail cart from the form, validated. */
export function parseRetail(formData: FormData): { ok: true; v: SaleCreateInput } | { ok: false; error: string } {
  const parsed = saleCreateSchema.safeParse({
    customer_id: formData.get('customer_id'),
    tax_rate: formData.get('tax_rate'),
    tax_mode: formData.get('tax_mode'),
    tax_exempt_reason: formData.get('tax_exempt_reason'),
    tax_exempt_certificate: formData.get('tax_exempt_certificate'),
    discount_amount: formData.get('discount_amount'),
    notes: formData.get('notes'),
    items: readItems(formData),
  })
  if (!parsed.success) return { ok: false, error: 'validationFailed' }
  if (parsed.data.items.length === 0) return { ok: false, error: 'cartEmpty' }
  return { ok: true, v: parsed.data }
}

export function toLines(items: SaleItemInput[]): SaleLineInput[] {
  return items.map((it) => ({
    inventory_item_id: it.inventory_item_id ?? null,
    description: it.description,
    quantity: Number(it.quantity),
    unit_price: Number(it.unit_price),
    line_discount: Number(it.line_discount ?? 0),
  }))
}

export type CreatedSale = { saleId: string; saleNumber: string | null; total: number }

/** sale_create (0076: row locks, cents, pieces marked sold) + the audit row. */
export async function createRetailSale(
  c: CounterContext,
  v: SaleCreateInput,
): Promise<{ ok: true; sale: CreatedSale } | { ok: false; error: string }> {
  // Customer alerts (patches/0222): a blocking alert or the ban is refused
  // unless someone allowed to override approved it on the picker's popup.
  const alertGate = await customerAlertGate({
    tenantId: c.tenantId,
    customerId: v.customer_id,
    kind: 'sale',
    userId: c.userId,
  })
  if (!alertGate.ok) return { ok: false, error: alertGate.error }
  const r = await saleCreate({
    tenantId: c.tenantId,
    userId: c.userId,
    registerSessionId: c.registerSessionId,
    customerId: v.customer_id ?? null,
    taxRate: v.tax_rate,
    taxMode: v.tax_mode,
    taxExempt: taxExemptionOf(v),
    discount: v.discount_amount,
    notes: v.notes ?? null,
    items: toLines(v.items),
  })
  if (!r.ok) return { ok: false, error: posErrorKey(r.error) }
  await markOverrideUsed(c.tenantId, alertGate.overrideId, r.data.saleId)
  // Sales CRM: a customer nobody has becomes this clerk's (never fails the sale).
  await autoAssignSalesperson({ tenantId: c.tenantId, customerId: v.customer_id, userId: c.userId, how: 'auto_sale' })
  // Sales channels (patches/0275): the sale's own transaction queued "gone"
  // for every channel listing its pieces; send it now, after the answer.
  if (v.items.some((it) => it.inventory_item_id)) after(() => kickChannelOutbox(c.tenantId))

  await logAudit({
    tenantId: c.tenantId,
    userId: c.userId,
    action: 'sale_create',
    tableName: 'sales',
    recordId: r.data.saleId,
    changes: {
      sale_number: r.data.saleNumber,
      sale_kind: 'retail',
      customer_id: v.customer_id ?? null,
      total: r.data.total,
      item_count: v.items.length,
      ...(v.tax_mode === 'exempt'
        ? { tax_exempt_reason: v.tax_exempt_reason, tax_exempt_certificate: v.tax_exempt_certificate }
        : {}),
    },
  })
  return { ok: true, sale: r.data }
}

// ── ID for card payments (patches/0284) ────────────────────────────────────
//
// The card amount is only known for sure once the sale is written (the
// database prices it). So the form sends the amount it shows (`card_amount`)
// and Charge checks it BEFORE writing anything — a refusal leaves nothing
// behind — and checks again with the real amount right before the card is
// charged or recorded (cardIdGate). The second check is the one that counts.

/** The card amount the Charge popup showed (form field card_amount); null = none sent. */
export function readCardAmount(fd: FormData): number | null {
  const text = String(fd.get('card_amount') ?? '').trim()
  if (text === '') return null
  const n = Number(text)
  return Number.isFinite(n) && n > 0 ? n : null
}

// ── Store credit as a tender at the counter (Eddy, 2026-12-14) ─────────────
//
// New sale completes the sale at once, and store credit could only be spent
// on an OPEN sale's page — so it could not be spent at the counter at all.
// The Charge popup now offers it: the credit is spent FIRST, through the same
// store_credit_redeem_on_sale function as the sale page (rule 19: the ledger
// debit, the payment row and the sale's paid total in one transaction), and
// the other tender pays what it leaves.

/** The store credit the clerk chose to use (form field store_credit); 0 = none. */
export function readStoreCredit(fd: FormData): { ok: true; amount: number } | { ok: false; error: string } {
  const text = String(fd.get('store_credit') ?? '').trim()
  if (text === '') return { ok: true, amount: 0 }
  const cents = moneyCents(text)
  if (!Number.isFinite(cents) || cents < 0) return { ok: false, error: 'store_credit_invalid_amount' }
  return { ok: true, amount: cents / 100 }
}

/**
 * BEFORE the sale is written: store credit is on, the sale has a customer and
 * that customer has the balance. Null = fine (or no credit asked). The
 * database function checks again under a row lock.
 */
export async function checkStoreCredit(
  c: CounterContext,
  customerId: string | null,
  amount: number,
): Promise<string | null> {
  if (amount <= 0) return null
  if (!customerId) return 'store_credit_no_customer'
  const admin = createAdminClient()
  if (!(await isStoreCreditEnabled(admin, c.tenantId))) return 'store_credit_disabled'
  const { data, error } = await admin
    .from('customers')
    .select('store_credit_balance')
    .eq('id', customerId)
    .eq('tenant_id', c.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error || !data) return 'store_credit_failed'
  if (Math.round(amount * 100) > Math.round(Number(data.store_credit_balance ?? 0) * 100)) {
    return 'store_credit_insufficient_balance'
  }
  return null
}

/**
 * AFTER the sale is written: spend the credit on it, never more than its
 * total. Answers what was applied; the other tender pays the rest.
 */
export async function applyStoreCredit(
  c: CounterContext,
  sale: CreatedSale,
  customerId: string | null,
  amount: number,
): Promise<{ ok: true; applied: number } | { ok: false; error: string }> {
  const cents = Math.min(Math.round(amount * 100), Math.round(sale.total * 100))
  if (cents <= 0) return { ok: true, applied: 0 }
  const applied = cents / 100
  const r = await redeemOnSale({
    admin: createAdminClient(),
    tenantId: c.tenantId,
    saleId: sale.saleId,
    amount: applied,
    performedBy: c.userId,
  })
  if (!r.ok) return { ok: false, error: r.error }
  await logAudit({
    tenantId: c.tenantId,
    userId: c.userId,
    action: 'store_credit_redeem',
    tableName: 'sale_payments',
    recordId: r.salePaymentId,
    changes: {
      sale_id: sale.saleId,
      customer_id: customerId,
      amount: applied,
      store_credit_event_id: r.eventId,
      balance_after: r.newBalance,
      at: 'charge',
    },
  })
  return { ok: true, applied }
}
