import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { shopReportRange } from '@/lib/reports/shop-range'
import { resolveReportScope } from '@/lib/reports/tenant-scope'
import { commissionsWho } from '@/lib/team/commissions'
import { loadCommissionReport } from '@/lib/team/commissions-server'
import CommissionReportContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /reports/commissions (patches/0329): 'team.commissions_view' = your own;
 * 'team.commissions_all' = everyone's or one person's (commissionsWho
 * decides before anything is read).
 */
export default async function CommissionReportPage(props: { searchParams: Promise<{ from?: string; to?: string; who?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('team.commissions_view') && !ctx.can('team.commissions_all')) redirect('/reports')
  const params = await props.searchParams
  const range = await shopReportRange({
    supabase: ctx.supabase,
    tenantId: ctx.tenantId,
    from: params.from,
    to: params.to,
    defaultFromDays: -13,
    defaultToDays: 0,
  })
  const canAll = ctx.can('team.commissions_all')
  const who = commissionsWho(params.who, { userId: ctx.userId, canAll })
  const scope = await resolveReportScope({ supabase: ctx.supabase, tenantId: ctx.tenantId })
  const report = await loadCommissionReport({ tenantIds: scope.tenantIds, range, who })
  return <CommissionReportContent from={range.from} to={range.to} report={report} who={who} userId={ctx.userId} canAll={canAll} />
}
