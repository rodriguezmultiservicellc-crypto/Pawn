import { loadMemoVendors, loadOpenMemos, loadSupplierNames, memoContext } from '@/lib/inventory/memo-server'
import { shopToday } from '@/lib/inventory/receiving-server'
import MemoStock from './content'

const UUID = /^[0-9a-f-]{36}$/i

/** /inventory/memo — the vendors' pieces on memo (patches/0325), 'inventory.memo'. */
export default async function MemoPage(props: { searchParams: Promise<{ vendor?: string }> }) {
  const { ctx, tenantId, admin } = await memoContext()
  const params = await props.searchParams
  const vendorFilter = params.vendor && UUID.test(params.vendor) ? params.vendor : null

  const [memos, vendors, suppliers, today] = await Promise.all([
    loadOpenMemos(admin, tenantId, vendorFilter),
    loadMemoVendors(admin, tenantId),
    loadSupplierNames(admin, tenantId),
    shopToday(ctx, tenantId),
  ])

  return (
    <MemoStock
      memos={memos}
      vendors={vendors}
      suppliers={suppliers}
      today={today}
      vendorFilter={vendorFilter}
      canReceive={ctx.can('inventory.receiving')}
    />
  )
}
