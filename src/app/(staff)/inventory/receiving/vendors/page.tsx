import { loadVendors, receivingContext } from '@/lib/inventory/receiving-server'
import VendorsContent from './content'

/** /inventory/receiving/vendors — the shop's suppliers (patches/0140). */
export default async function VendorsPage() {
  const { tenantId } = await receivingContext()
  return <VendorsContent vendors={await loadVendors(tenantId)} />
}
