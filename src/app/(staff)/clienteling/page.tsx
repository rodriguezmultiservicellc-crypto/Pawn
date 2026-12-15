import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { clientelingOn } from '@/lib/clienteling/server'
import { loadMyDay } from '@/lib/clienteling/followups-server'
import MyDayContent from './content'

/**
 * /clienteling — My day: the salesperson's follow-ups (patches/0243; rule 68).
 * The store's switch AND 'clienteling.use'. A phone locked to quick intake
 * holds no CRM permission (its permissions are cut in getCtx, rule 64).
 */
export default async function MyDayPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('clienteling.use') || !(await clientelingOn(ctx.tenantId))) redirect('/dashboard')
  const day = await loadMyDay(ctx.tenantId, ctx.userId)
  return <MyDayContent day={day} userId={ctx.userId} canManage={ctx.can('clienteling.manage')} />
}
