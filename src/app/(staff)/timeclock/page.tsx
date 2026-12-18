import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadOnTheClock, loadTimeclockStore, myOpenShift } from '@/lib/team/timeclock-server'
import { loadPinState } from '@/lib/auth/staff-logins-server'
import TimeClockContent from './content'

export const dynamic = 'force-dynamic'

/** /timeclock — clock in / out with the counter PIN or as yourself (patches/0330). */
export default async function TimeClockPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('team.timeclock') && !ctx.can('team.timeclock_manage')) redirect('/dashboard')
  const [store, onClock, mine, pins] = await Promise.all([
    loadTimeclockStore(ctx.tenantId),
    loadOnTheClock(ctx.tenantId),
    myOpenShift(ctx.tenantId, ctx.userId),
    loadPinState(ctx.tenantId),
  ])
  return <TimeClockContent store={store} onClock={onClock} mine={mine} pinsOn={pins.enabled} />
}
