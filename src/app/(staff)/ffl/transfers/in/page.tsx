import { fflContext, loadTransfers } from '@/lib/ffl/server'
import TransferInContent from './content'

export const dynamic = 'force-dynamic'

/** /ffl/transfers/in — firearms received from another licensee (patches/0153). */
export default async function TransferInPage() {
  const { tenantId } = await fflContext()
  return <TransferInContent rows={await loadTransfers(tenantId, 'in')} />
}
