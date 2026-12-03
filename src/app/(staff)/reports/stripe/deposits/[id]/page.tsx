import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { financialsAccount, linkPaymentIntents, loadDeposit } from '@/lib/stripe/financials-server'
import { depositTotals } from '@/lib/stripe/financials'
import DepositContent from './content'

export const dynamic = 'force-dynamic'

type Params = Promise<{ id: string }>

/** /reports/stripe/deposits/<payout id> — what one bank deposit is made of. */
export default async function StripeDepositPage(props: { params: Params }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('reports.stripe')) redirect('/reports')
  await requirePermission(ctx.tenantId, 'reports.stripe')

  const { id } = await props.params
  if (!/^po_[A-Za-z0-9]+$/.test(id)) redirect('/reports/stripe')

  const account = await financialsAccount(ctx.tenantId)
  if (!account.ok) redirect('/reports/stripe')

  const { timezone } = await loadTenantRules(ctx.supabase, ctx.tenantId)
  let state: Parameters<typeof DepositContent>[0]['state']
  try {
    const detail = await loadDeposit(account.target, id)
    const links = await linkPaymentIntents(ctx.tenantId, detail.rows.map((r) => r.paymentIntentId ?? ''))
    state = { kind: 'ready', detail, totals: depositTotals(detail.rows), links, timezone }
  } catch (e) {
    console.error('[reports/stripe/deposit]', e)
    state = { kind: 'error', message: e instanceof Error ? e.message : String(e) }
  }
  return <DepositContent state={state} />
}
