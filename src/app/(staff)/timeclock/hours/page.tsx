import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadWeek } from '@/lib/team/timeclock-server'
import { commissionsWho } from '@/lib/team/commissions'
import HoursContent from './content'

export const dynamic = 'force-dynamic'
const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * /timeclock/hours — a week's hours (patches/0330). 'team.timeclock' = your
 * own; 'team.timeclock_manage' = everyone's or one person's, and the fixes.
 */
export default async function HoursPage(props: { searchParams: Promise<{ date?: string; who?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const canManage = ctx.can('team.timeclock_manage')
  if (!ctx.can('team.timeclock') && !canManage) redirect('/dashboard')
  const p = await props.searchParams
  // The same "whose" rule as commissions: your own, or anyone with the manage key.
  const who = commissionsWho(p.who, { userId: ctx.userId, canAll: canManage })
  const week = await loadWeek({ tenantId: ctx.tenantId, who, date: p.date && DATE.test(p.date) ? p.date : null })
  return <HoursContent view={week} who={who} userId={ctx.userId} canManage={canManage} />
}
