import { loadMemoVendors, loadOpenMemos, loadRecentlyEnded, loadSupplierNames, memoContext } from '@/lib/inventory/memo-server'
import { shopToday } from '@/lib/inventory/receiving-server'
import MemoStock from './content'

const UUID = /^[0-9a-f-]{36}$/i

/** /inventory/memo — the vendors' pieces on memo (patches/0325), 'inventory.memo'. */
export default async function MemoPage(props: { searchParams: Promise<{ vendor?: string }> }) {
  const { ctx, tenantId, admin } = await memoContext()
  const params = await props.searchParams
  const vendorFilter = params.vendor && UUID.test(params.vendor) ? params.vendor : null

  const [memos, vendors, suppliers, today, recent] = await Promise.all([
    loadOpenMemos(admin, tenantId, vendorFilter),
    loadMemoVendors(admin, tenantId),
    loadSupplierNames(admin, tenantId),
    shopToday(ctx, tenantId),
    // Returned / bought / taken off memo lately, with Undo (patches/0332).
    loadRecentlyEnded(admin, tenantId, vendorFilter),
  ])

  return (
    <MemoStock
      memos={memos}
      recent={recent}
      vendors={vendors}
      suppliers={suppliers}
      today={today}
      vendorFilter={vendorFilter}
      canReceive={ctx.can('inventory.receiving')}
    />
  )
}
