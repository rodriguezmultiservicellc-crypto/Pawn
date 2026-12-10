import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { mayQuickIntake } from '@/lib/permissions/catalog'
import QuickIntakeContent from './content'

/**
 * Repair quick intake, made for a phone (Eddy, 2026-12-08; patches/0209):
 * the envelope number first, then the photos — saved as a repair draft with no
 * customer. The computer continues it from Repair > Drafts. Permission
 * QUICK_INTAKE_KEYS, repair module on.
 */
export default async function RepairQuickIntakePage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_repair')
    .eq('id', ctx.tenantId)
    .maybeSingle()
  if (!tenant?.has_repair) redirect('/dashboard')
  if (!mayQuickIntake(ctx.can)) redirect('/repair')
  return <QuickIntakeContent tenantId={ctx.tenantId} />
}
