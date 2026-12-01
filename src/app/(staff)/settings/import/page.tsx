import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { resolveImportRole } from '@/lib/imports/access'
import ImportHubContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /settings/import — every import in one place, grouped by the system the
 * records come from (Eddy, 2026-11-30: "imports from other applications,
 * Bravo Pawn etc."). Each wizard lives under it: customers, inventory, sales.
 * Owner / manager / chain_admin (resolveImportRole), like each wizard.
 */
export default async function ImportHubPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!(await resolveImportRole(ctx))) redirect('/settings')

  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_retail, has_pawn')
    .eq('id', ctx.tenantId)
    .maybeSingle()

  return <ImportHubContent hasRetail={tenant?.has_retail === true} hasPawn={tenant?.has_pawn === true} />
}
