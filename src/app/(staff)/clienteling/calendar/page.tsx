import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { clientelingOn } from '@/lib/clienteling/server'
import { loadCalendar } from '@/lib/clienteling/appointments-server'
import { CALENDAR_VIEWS, calendarWho, isIsoDate, type CalendarView } from '@/lib/clienteling/appointments'
import CalendarContent from './content'

/**
 * /clienteling/calendar — the Sales CRM calendar (patches/0327; Eddy,
 * 2026-12-19). The store's switch AND 'clienteling.use'. Each person sees
 * their own appointments and follow-ups; 'clienteling.manage' sees everyone's
 * or one person's (`calendarWho` decides before anything is read).
 */
export default async function CalendarPage(props: { searchParams: Promise<{ view?: string; date?: string; who?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('clienteling.use') || !(await clientelingOn(ctx.tenantId))) redirect('/dashboard')
  const p = await props.searchParams
  const view: CalendarView = (CALENDAR_VIEWS as ReadonlyArray<string>).includes(p.view ?? '') ? (p.view as CalendarView) : 'week'
  const canManage = ctx.can('clienteling.manage')
  const who = calendarWho(p.who, { userId: ctx.userId, canManage })
  const calendar = await loadCalendar({ tenantId: ctx.tenantId, who, view, date: isIsoDate(p.date) ? p.date : null })
  return <CalendarContent calendar={calendar} userId={ctx.userId} canManage={canManage} />
}
