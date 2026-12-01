import { fflContext, loadStockFirearms, loadTransfers } from '@/lib/ffl/server'
import TransferOutContent from './content'

export const dynamic = 'force-dynamic'

/** /ffl/transfers/out — firearms shipped to another licensee (patches/0153). */
export default async function TransferOutPage() {
  const { tenantId } = await fflContext()
  const [rows, stock] = await Promise.all([loadTransfers(tenantId, 'out'), loadStockFirearms(tenantId)])
  return <TransferOutContent rows={rows} stock={stock} />
}
