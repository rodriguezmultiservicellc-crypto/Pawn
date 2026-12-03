import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import type { TicketCounter } from '@/lib/pawn/ticket-number'
import TicketNumbersContent, { type CounterView } from './content'

/**
 * /settings/ticket-numbers — where the shop's pawn (PT-) and buy (BT-)
 * numbers continue (patches/0162). Permission 'settings.ticket_numbers', at a
 * shop with pawn on.
 */
export default async function TicketNumbersPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  if (!ctx.can('settings.ticket_numbers')) redirect('/settings')

  const admin = createAdminClient()
  const { data: tenant } = await admin.from('tenants').select('has_pawn').eq('id', ctx.tenantId).maybeSingle()
  if (!tenant?.has_pawn) redirect('/settings')

  const { data } = await admin.rpc('ticket_counter_status', { p_tenant: ctx.tenantId })
  const status = (data ?? {}) as Record<TicketCounter, { next: number; highest_used: number | null }>
  const view = (c: TicketCounter): CounterView => ({
    counter: c,
    next: Number(status[c]?.next ?? 1),
    highestUsed: status[c]?.highest_used == null ? null : Number(status[c].highest_used),
  })

  return <TicketNumbersContent counters={[view('loan_ticket'), view('buy_ticket')]} />
}
