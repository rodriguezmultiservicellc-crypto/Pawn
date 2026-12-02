import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadCrmLeads, loadCrmOwners } from '@/lib/crm/server'
import CrmListContent from './content'

export const dynamic = 'force-dynamic'

/** /admin/crm — Sales CRM (patches/0171). Superadmin only. */
export default async function AdminCrmPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  const [leads, owners] = await Promise.all([loadCrmLeads(), loadCrmOwners()])
  return <CrmListContent leads={leads} owners={owners} />
}
