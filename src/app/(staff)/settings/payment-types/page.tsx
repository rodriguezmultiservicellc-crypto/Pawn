import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadPaymentTypes } from '@/lib/pos/payment-types-server'
import PaymentTypesContent from './content'

export const dynamic = 'force-dynamic'

/** /settings/payment-types — the shop's payment types (patches/0196). 'settings.payment_types'. */
export default async function PaymentTypesPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('settings.payment_types')) redirect('/settings')
  const types = await loadPaymentTypes(ctx.tenantId, { activeOnly: false })
  return <PaymentTypesContent types={types} />
}
