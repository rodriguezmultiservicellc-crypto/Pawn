import { notFound } from 'next/navigation'
import { loadInvoice, loadInvoices, loadPayments, receivingContext, shopToday } from '@/lib/inventory/receiving-server'
import { loadTagTemplates } from '@/lib/labels/load'
import { templateChoices } from '@/lib/labels/templates'
import type { ReceiptPricing } from '@/lib/inventory/receiving'
import ReceiptView, { type ReceiptGroupView } from './view'
import { loadMemoOfBill } from '@/lib/inventory/memo-server'

const UUID = /^[0-9a-f-]{36}$/i

/** /inventory/receiving/[id] — one receipt: its groups and every item it
 *  made (patches/0140). */
export default async function ReceiptPage(props: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ new?: string }>
}) {
  const { id } = await props.params
  const { new: justReceived } = await props.searchParams
  if (!UUID.test(id)) notFound()
  const { ctx, tenantId, admin } = await receivingContext()

  const { data: receipt } = await admin
    .from('inventory_receipts')
    .select('id, receipt_number, invoice_number, received_on, notes, total_cost, item_count, created_by, vendor_id, kind, memo_id, sendout_id, vendor:vendors(name)')
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .is('deleted_at', null)
    .maybeSingle()
  if (!receipt) notFound()

  const [{ data: lines }, { data: items }, { data: by }, templates, invoice, vendorInvoices, payments, today] = await Promise.all([
    admin
      .from('inventory_receipt_lines')
      .select('id, position, pricing, rate, group_grams, line_cost, item_count, label')
      .eq('tenant_id', tenantId)
      .eq('receipt_id', id)
      .order('position'),
    // The items stay readable by staff RLS; tenant-filtered all the same.
    ctx.supabase
      .from('inventory_items')
      .select('id, sku, description, category, metal, karat, weight_grams, cost_basis, list_price, status, receipt_line_id')
      .eq('tenant_id', tenantId)
      .eq('receipt_id', id)
      .is('deleted_at', null)
      .order('sku_number'),
    receipt.created_by
      ? admin.from('profiles').select('full_name, email').eq('id', receipt.created_by).maybeSingle()
      : Promise.resolve({ data: null }),
    loadTagTemplates(ctx.supabase, tenantId),
    // What is owed on it (patches/0141), and the vendor's other invoices
    // so one payment can pay several.
    loadInvoice(admin, tenantId, id),
    loadInvoices(admin, tenantId, receipt.vendor_id),
    loadPayments(admin, tenantId, { receiptId: id }),
    shopToday(ctx, tenantId),
  ])
  // A memo bill (patches/0325) is for one memo piece, not a delivery.
  const memo = receipt.memo_id ? await loadMemoOfBill(admin, tenantId, receipt.memo_id) : null
  if (!invoice) notFound()
  // A workshop bill (patches/0331) is for one repair send-out.
  const { data: sendout } = receipt.sendout_id
    ? await admin
        .from('repair_sendouts')
        .select('sendout_number, ticket_id, ticket:repair_tickets!repair_sendouts_ticket_id_fkey(ticket_number)')
        .eq('tenant_id', tenantId)
        .eq('id', receipt.sendout_id)
        .maybeSingle()
    : { data: null }
  const repairBill = sendout
    ? {
        number: sendout.sendout_number,
        ticketId: sendout.ticket_id,
        ticketNumber: (sendout.ticket as unknown as { ticket_number: string | null } | null)?.ticket_number ?? '',
      }
    : null

  const groups: ReceiptGroupView[] = (lines ?? []).map((l) => ({
    id: l.id,
    pricing: l.pricing as ReceiptPricing,
    rate: Number(l.rate),
    group_grams: l.group_grams == null ? null : Number(l.group_grams),
    line_cost: Number(l.line_cost),
    item_count: l.item_count,
    label: l.label,
    items: (items ?? [])
      .filter((i) => i.receipt_line_id === l.id)
      .map((i) => ({
        id: i.id,
        sku: i.sku,
        description: i.description,
        category: i.category,
        metal: i.metal,
        karat: i.karat,
        weight_grams: i.weight_grams == null ? null : Number(i.weight_grams),
        cost: Number(i.cost_basis),
        list_price: i.list_price == null ? null : Number(i.list_price),
        status: i.status,
      })),
  }))

  return (
    <ReceiptView
      receipt={{
        receipt_number: receipt.receipt_number,
        invoice_number: receipt.invoice_number,
        received_on: receipt.received_on,
        notes: receipt.notes,
        total_cost: Number(receipt.total_cost),
        item_count: receipt.item_count,
        vendor: (receipt.vendor as unknown as { name: string } | null)?.name ?? '—',
        received_by: by?.full_name?.trim() || by?.email || null,
      }}
      groups={groups}
      tagChoices={templateChoices(templates, 'inventory')}
      justReceived={justReceived === '1'}
      invoice={invoice}
      vendorInvoices={vendorInvoices}
      payments={payments}
      today={today}
      memo={memo}
      repairBill={repairBill}
    />
  )
}
