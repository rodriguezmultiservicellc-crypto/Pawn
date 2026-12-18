import 'server-only'

import { guardReportRequest } from '@/lib/reports/api-guard'
import { hasPermission } from '@/lib/supabase/guards'
import { commissionsWho } from '@/lib/team/commissions'
import { loadCommissionReport } from '@/lib/team/commissions-server'

/** The CSV / PDF of /reports/commissions: the same keys and the same "whose" rule as the page. */
export async function commissionExport(req: Request) {
  const guarded = await guardReportRequest(req)
  if (guarded instanceof Response) return guarded
  const [own, all] = await Promise.all([
    hasPermission(guarded.tenantId, 'team.commissions_view'),
    hasPermission(guarded.tenantId, 'team.commissions_all'),
  ])
  if (!own && !all) return new Response('forbidden', { status: 403 })
  const who = commissionsWho(new URL(req.url).searchParams.get('who'), { userId: guarded.userId, canAll: all })
  const report = await loadCommissionReport({ tenantIds: guarded.scope.tenantIds, range: guarded.range, who })
  return { guarded, report, who }
}
