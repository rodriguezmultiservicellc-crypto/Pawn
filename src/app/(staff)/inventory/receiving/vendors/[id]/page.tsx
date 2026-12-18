import { notFound } from 'next/navigation'
import { loadInvoices, loadPayments, loadVendors, receivingContext, shopToday } from '@/lib/inventory/receiving-server'
import { summarizeOwed, owesNothing } from '@/lib/inventory/payables'
import VendorAccount from './account'

const UUID = /^[0-9a-f-]{36}$/i

/** /inventory/receiving/vendors/[id] — one vendor's account: what is owed,
 *  every invoice, every payment (patches/0141). */
export default async function VendorAccountPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params
  if (!UUID.test(id)) notFound()
  const { ctx, tenantId, admin } = await receivingContext()
  const [vendors, invoices, payments, today] = await Promise.all([
    loadVendors(tenantId),
    loadInvoices(admin, tenantId, id),
    loadPayments(admin, tenantId, { vendorId: id }),
    shopToday(ctx, tenantId),
  ])
  const vendor = vendors.find((v) => v.id === id)
  if (!vendor) notFound()
  const owed = summarizeOwed(
    invoices.map((i) => ({ vendorId: i.vendor_id, total: i.total, paid: i.paid, dueOn: i.due_on, voided: owesNothing(i) })),
    today,
  ).all
  return <VendorAccount vendor={vendor} invoices={invoices} payments={payments} owed={owed} today={today} />
}
