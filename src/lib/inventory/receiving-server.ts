import 'server-only'

/**
 * Receiving (patches/0140): reads for the pages. vendors / inventory_receipts
 * / inventory_receipt_lines have RLS on with NO policy, so they are read with
 * the admin client — ONLY after requirePermission('inventory.receiving'), and
 * always filtered by tenant_id (rule 8).
 */

import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Vendor } from './receiving'
import type { InvoiceView, PaymentView, ReceiptTerms, VendorPaymentMethod } from './payables'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { redirect } from 'next/navigation'

type Admin = ReturnType<typeof createAdminClient>

/** The shop's today (rule 18), for due / overdue. */
export async function shopToday(ctx: { supabase: Parameters<typeof loadTenantRules>[0] }, tenantId: string) {
  const rules = await loadTenantRules(ctx.supabase, tenantId)
  return todayInTimezone(rules.timezone)
}

const INVOICE_COLS =
  'id, receipt_number, invoice_number, vendor_id, received_on, due_on, terms, net_days, total_cost, paid_total, item_count, voided_at, void_reason, kind, on_memo, vendor:vendors(name)'

type InvoiceRaw = {
  id: string
  receipt_number: string
  invoice_number: string | null
  vendor_id: string
  received_on: string
  due_on: string
  terms: string
  net_days: number | null
  total_cost: number | string
  paid_total: number | string
  item_count: number
  voided_at: string | null
  void_reason: string | null
  kind: string
  on_memo: boolean
  vendor: { name: string } | null
}

const toInvoice = (r: InvoiceRaw): InvoiceView => ({
  id: r.id,
  receipt_number: r.receipt_number,
  invoice_number: r.invoice_number,
  vendor_id: r.vendor_id,
  vendor: r.vendor?.name ?? '—',
  received_on: r.received_on,
  due_on: r.due_on,
  terms: r.terms as ReceiptTerms,
  net_days: r.net_days,
  total: Number(r.total_cost),
  paid: Number(r.paid_total),
  item_count: r.item_count,
  voided_at: r.voided_at,
  void_reason: r.void_reason,
  kind: r.kind === 'memo_bill' || r.kind === 'repair_bill' ? r.kind : 'stock',
  on_memo: r.on_memo === true,
})

/** Every receipt of the shop (or of one vendor), newest received first.
 *  Paged: what is owed must add up every invoice. */
export async function loadInvoices(admin: Admin, tenantId: string, vendorId?: string | null): Promise<InvoiceView[]> {
  const rows = await allRows<InvoiceRaw>('receiving_invoices', (from, to) => {
    let q = admin
      .from('inventory_receipts')
      .select(INVOICE_COLS)
      .eq('tenant_id', tenantId)
      .is('deleted_at', null)
    if (vendorId) q = q.eq('vendor_id', vendorId)
    return q.order('received_on', { ascending: false }).order('id').range(from, to)
  })
  return rows.map(toInvoice)
}

export async function loadInvoice(admin: Admin, tenantId: string, id: string): Promise<InvoiceView | null> {
  const { data } = await admin
    .from('inventory_receipts')
    .select(INVOICE_COLS)
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
  return data ? toInvoice(data as unknown as InvoiceRaw) : null
}

/** A vendor's payments, or the payments that paid one invoice; newest
 *  first, with what each put on which invoice. */
export async function loadPayments(
  admin: Admin,
  tenantId: string,
  by: { vendorId: string } | { receiptId: string },
): Promise<PaymentView[]> {
  let ids: string[] | null = null
  if ('receiptId' in by) {
    const { data } = await admin
      .from('vendor_payment_allocations')
      .select('payment_id')
      .eq('tenant_id', tenantId)
      .eq('receipt_id', by.receiptId)
    ids = [...new Set((data ?? []).map((a) => a.payment_id))]
    if (ids.length === 0) return []
  }
  const cols =
    'id, payment_number, vendor_id, paid_on, amount, method, reference, from_drawer, notes, voided_at, void_reason, created_at'
  type Raw = {
    id: string
    payment_number: string
    vendor_id: string
    paid_on: string
    amount: number | string
    method: string
    reference: string | null
    from_drawer: boolean
    notes: string | null
    voided_at: string | null
    void_reason: string | null
    created_at: string
  }
  const payments: Raw[] = []
  if (ids) {
    for (const part of chunks(ids)) {
      const { data } = await admin.from('vendor_payments').select(cols).eq('tenant_id', tenantId).in('id', part)
      payments.push(...((data ?? []) as Raw[]))
    }
  } else {
    const vendorId = (by as { vendorId: string }).vendorId
    payments.push(
      ...(await allRows<Raw>('vendor_payments', (from, to) =>
        admin
          .from('vendor_payments')
          .select(cols)
          .eq('tenant_id', tenantId)
          .eq('vendor_id', vendorId)
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, to),
      )),
    )
  }
  if (payments.length === 0) return []

  const allocs: Array<{ payment_id: string; receipt_id: string; amount: number | string; receipt: { receipt_number: string } | null }> = []
  for (const part of chunks(payments.map((p) => p.id))) {
    const { data } = await admin
      .from('vendor_payment_allocations')
      .select('payment_id, receipt_id, amount, receipt:inventory_receipts(receipt_number)')
      .eq('tenant_id', tenantId)
      .in('payment_id', part)
    allocs.push(...((data ?? []) as unknown as typeof allocs))
  }
  return payments
    .sort((a, b) => (a.paid_on === b.paid_on ? (a.created_at < b.created_at ? 1 : -1) : a.paid_on < b.paid_on ? 1 : -1))
    .map((p) => ({
      id: p.id,
      payment_number: p.payment_number,
      vendor_id: p.vendor_id,
      paid_on: p.paid_on,
      amount: Number(p.amount),
      method: p.method as VendorPaymentMethod,
      reference: p.reference,
      from_drawer: p.from_drawer,
      notes: p.notes,
      voided_at: p.voided_at,
      void_reason: p.void_reason,
      allocations: allocs
        .filter((a) => a.payment_id === p.id)
        .map((a) => ({ receipt_id: a.receipt_id, receipt_number: a.receipt?.receipt_number ?? '', amount: Number(a.amount) })),
    }))
}

/** The caller's tenant + user + admin client, after the permission check
 * ('inventory.receiving': who receives stock and sees what it cost). */
export async function receivingContext() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requirePermission(ctx.tenantId, 'inventory.receiving')
  return { ctx, tenantId: ctx.tenantId, userId, admin: createAdminClient() }
}

export async function loadVendors(tenantId: string): Promise<Vendor[]> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('vendors')
    .select('id, name, contact_name, phone, email, notes, is_active')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('name')
  return data ?? []
}
