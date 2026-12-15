import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { clientelingOn } from '@/lib/clienteling/server'
import { loadTeam } from '@/lib/clienteling/followups-server'
import TeamContent from './content'

/** /clienteling/team — the manager's view (patches/0243; rule 68). 'clienteling.manage' and the store's switch. */
export default async function SalesTeamPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('clienteling.manage') || !(await clientelingOn(ctx.tenantId))) redirect('/dashboard')
  const team = await loadTeam(ctx.tenantId)
  return <TeamContent team={team} userId={ctx.userId} />
}
