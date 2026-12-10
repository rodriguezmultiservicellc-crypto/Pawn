import { loadInvoices, loadVendors, receivingContext, shopToday } from '@/lib/inventory/receiving-server'
import { summarizeOwed } from '@/lib/inventory/payables'
import VendorsContent from './content'

/** /inventory/receiving/vendors — the shop's suppliers and what is owed to
 *  each (patches/0140-0141). */
export default async function VendorsPage() {
  const { ctx, tenantId, admin } = await receivingContext()
  const [vendors, invoices, today] = await Promise.all([
    loadVendors(tenantId),
    loadInvoices(admin, tenantId),
    shopToday(ctx, tenantId),
  ])
  const { byVendor } = summarizeOwed(
    invoices.map((i) => ({ vendorId: i.vendor_id, total: i.total, paid: i.paid, dueOn: i.due_on, voided: i.voided_at != null })),
    today,
  )
  return <VendorsContent vendors={vendors} owed={byVendor} />
}
