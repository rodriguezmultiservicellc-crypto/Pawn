import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { bookTopupSession, loadStoreCredit } from '@/lib/campaigns/credit-server'
import TextCreditContent, { type TopupNotice } from './content'

export const dynamic = 'force-dynamic'

/**
 * Settings → Text credit (patches/0310, rule 83): the store's prepaid balance
 * for text campaigns, buying more (Stripe Checkout on Sol's account), the
 * statement and the low-balance line. Permission 'customers.text_credit'.
 * Coming back from Stripe (?session_id=) books the payment here too — the
 * webhook books it as well; the database books a session once.
 */
export default async function TextCreditPage(props: { searchParams: Promise<{ session_id?: string; cancelled?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'customers.text_credit')
  const sp = await props.searchParams

  let notice: TopupNotice = null
  if (sp.session_id) {
    const r = await bookTopupSession(sp.session_id, ctx.tenantId)
    notice = r.ok ? { kind: 'paid', amount: r.amount } : r.error === 'not_paid' ? { kind: 'pending' } : { kind: 'failed' }
  } else if (sp.cancelled) {
    notice = { kind: 'cancelled' }
  }

  return <TextCreditContent credit={await loadStoreCredit(ctx.tenantId)} notice={notice} />
}
