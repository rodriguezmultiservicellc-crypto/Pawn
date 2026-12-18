import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { shopReportRange } from '@/lib/reports/shop-range'
import { resolveReportScope } from '@/lib/reports/tenant-scope'
import { getMemoReport } from '@/lib/reports/memo'
import MemoReportContent from './content'

export const dynamic = 'force-dynamic'

type SearchParams = Promise<{ from?: string; to?: string }>

/** /reports/memo — memo stock from vendors (patches/0325), 'inventory.memo'. */
export default async function MemoReportPage(props: { searchParams: SearchParams }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('inventory.memo')) redirect('/reports')

  const params = await props.searchParams
  const range = await shopReportRange({
    supabase: ctx.supabase,
    tenantId: ctx.tenantId,
    from: params.from,
    to: params.to,
    defaultFromDays: -30,
    defaultToDays: 0,
  })
  const scope = await resolveReportScope({ supabase: ctx.supabase, tenantId: ctx.tenantId })
  // inventory_memos has no RLS policy: the service role, after the permission
  // check, with the tenant ids of the caller's own report scope.
  const report = await getMemoReport({ admin: createAdminClient(), tenantIds: scope.tenantIds, range })

  return <MemoReportContent from={range.from} to={range.to} report={report} />
}
