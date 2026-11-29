import { loadVendors, receivingContext } from '@/lib/inventory/receiving-server'
import ReceivingList, { type ReceiptRow } from './list'

const UUID = /^[0-9a-f-]{36}$/i

/** /inventory/receiving — every delivery received from a vendor (patches/0140). */
export default async function ReceivingPage(props: { searchParams: Promise<{ vendor?: string }> }) {
  const { tenantId, admin } = await receivingContext()
  const params = await props.searchParams
  const vendorFilter = params.vendor && UUID.test(params.vendor) ? params.vendor : null

  let query = admin
    .from('inventory_receipts')
    .select('id, receipt_number, invoice_number, received_on, total_cost, item_count, vendor:vendors(name)')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('received_on', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200)
  if (vendorFilter) query = query.eq('vendor_id', vendorFilter)

  const [{ data }, vendors] = await Promise.all([query, loadVendors(tenantId)])
  const rows: ReceiptRow[] = (data ?? []).map((r) => ({
    id: r.id,
    receipt_number: r.receipt_number,
    invoice_number: r.invoice_number,
    received_on: r.received_on,
    total_cost: Number(r.total_cost),
    item_count: r.item_count,
    vendor: (r.vendor as unknown as { name: string } | null)?.name ?? '—',
  }))

  return (
    <ReceivingList
      rows={rows}
      vendors={vendors.map((v) => ({ id: v.id, name: v.name }))}
      vendorFilter={vendorFilter}
    />
  )
}
