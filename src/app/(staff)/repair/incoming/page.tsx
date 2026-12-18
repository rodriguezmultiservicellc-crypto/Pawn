import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadIncomingJobs, loadIncomingStores } from '@/lib/repair/partners-server'
import IncomingContent from './content'

/**
 * Repair → Jobs from partner stores (patches/0334): the stores that send this
 * workshop their repairs (connected by Sol), each one's Pause switch
 * ('repair.manage'), and the open trade tickets they sent. 'repair.tickets'.
 */
export default async function IncomingJobsPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requirePermission(ctx.tenantId, 'repair.tickets')
  const admin = createAdminClient()
  const { data: tenant } = await admin.from('tenants').select('has_repair').eq('id', ctx.tenantId).maybeSingle()
  if (!tenant?.has_repair) redirect('/dashboard')
  const [stores, jobs] = await Promise.all([loadIncomingStores(admin, ctx.tenantId), loadIncomingJobs(admin, ctx.tenantId)])
  return <IncomingContent stores={stores} jobs={jobs} canPause={ctx.can('repair.manage')} />
}
