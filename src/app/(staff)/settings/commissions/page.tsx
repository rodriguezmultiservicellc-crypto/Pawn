import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadCommissionRules } from '@/lib/team/commissions-server'
import CommissionSettings from './content'

/** /settings/commissions — the store's commission rates (patches/0329), 'team.commissions_rules'. */
export default async function CommissionSettingsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('team.commissions_rules')) redirect('/settings')
  const rules = await loadCommissionRules(ctx.tenantId)
  return <CommissionSettings rules={rules} />
}
