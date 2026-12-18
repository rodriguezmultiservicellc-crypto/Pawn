import { loadInvoices, loadVendors, receivingContext, shopToday } from '@/lib/inventory/receiving-server'
import { invoiceStatus, summarizeOwed, owesNothing } from '@/lib/inventory/payables'
import ReceivingList, { type ReceivingFilter } from './list'

const UUID = /^[0-9a-f-]{36}$/i
const FILTERS: ReadonlyArray<ReceivingFilter> = ['all', 'unpaid', 'overdue', 'paid']

/** /inventory/receiving — every delivery received from a vendor, and what is
 *  still owed on it (patches/0140-0141). */
export default async function ReceivingPage(props: { searchParams: Promise<{ vendor?: string; status?: string }> }) {
  const { ctx, tenantId, admin } = await receivingContext()
  const params = await props.searchParams
  const vendorFilter = params.vendor && UUID.test(params.vendor) ? params.vendor : null
  const statusFilter = FILTERS.includes(params.status as ReceivingFilter) ? (params.status as ReceivingFilter) : 'all'

  const [invoices, vendors, today] = await Promise.all([
    loadInvoices(admin, tenantId, vendorFilter),
    loadVendors(tenantId),
    shopToday(ctx, tenantId),
  ])
  const owed = summarizeOwed(
    invoices.map((i) => ({ vendorId: i.vendor_id, total: i.total, paid: i.paid, dueOn: i.due_on, voided: owesNothing(i) })),
    today,
  ).all
  const rows = invoices.filter((i) => {
    if (statusFilter === 'all') return true
    const s = invoiceStatus({ total: i.total, paid: i.paid, dueOn: i.due_on, voided: i.voided_at != null, memo: i.on_memo }, today)
    return statusFilter === 'paid' ? s === 'paid' : statusFilter === 'overdue' ? s === 'overdue' : s !== 'paid' && s !== 'voided' && s !== 'memo'
  })

  return (
    <ReceivingList
      rows={rows.slice(0, 500)}
      owed={owed}
      today={today}
      vendors={vendors.map((v) => ({ id: v.id, name: v.name }))}
      vendorFilter={vendorFilter}
      statusFilter={statusFilter}
    />
  )
}
