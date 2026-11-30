import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { resolveImportRole } from '@/lib/imports/access'
import SalesImportContent from './content'

export default async function SalesImportPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_retail')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant?.has_retail) redirect('/dashboard')
  if (!(await resolveImportRole(ctx))) redirect('/pos/sales')

  return <SalesImportContent />
}
