import { loadInvoices, receivingContext, shopToday } from '@/lib/inventory/receiving-server'
import { dueSoon, owesNothing, summarizeOwed } from '@/lib/inventory/payables'
import PayablesContent from './content'

/**
 * Accounting → Payables (Eddy, 2026-12-19, modeled on Luna Azul's page): every
 * bill the store owes in one place — deliveries, memo bills (MB-) and outside
 * workshops (RB-). Read from the same receipts and math as Receiving (rule 38);
 * paying stays on the vendor's account page. 'inventory.receiving'.
 */
export default async function PayablesPage() {
  const { ctx, tenantId, admin } = await receivingContext()
  const [invoices, today] = await Promise.all([loadInvoices(admin, tenantId), shopToday(ctx, tenantId)])
  const owing = invoices.filter((i) => !owesNothing(i))
  const asOwed = owing.map((i) => ({ vendorId: i.vendor_id, total: i.total, paid: i.paid, dueOn: i.due_on }))
  const { all, byVendor } = summarizeOwed(asOwed, today)
  const soon = dueSoon(asOwed, today)

  const names = new Map(owing.map((i) => [i.vendor_id, i.vendor]))
  const oldest = new Map<string, string>()
  for (const i of owing) {
    if (i.total - i.paid <= 0) continue
    const o = oldest.get(i.vendor_id)
    if (!o || i.due_on < o) oldest.set(i.vendor_id, i.due_on)
  }
  const vendors = Object.entries(byVendor)
    .map(([id, s]) => ({ id, name: names.get(id) ?? '—', ...s, oldestDue: oldest.get(id) ?? null }))
    .sort((a, b) => b.overdue - a.overdue || b.owed - a.owed)

  return (
    <PayablesContent
      summary={all}
      soon={soon}
      vendors={vendors}
      bills={owing
        .filter((i) => i.total - i.paid > 0.004)
        .sort((a, b) => (a.due_on < b.due_on ? -1 : a.due_on > b.due_on ? 1 : 0))}
      today={today}
    />
  )
}
