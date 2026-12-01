'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { TICKET_NUMBER_MAX, TICKET_NUMBER_ROLES, type TicketCounter } from '@/lib/pawn/ticket-number'

export type SetNextResult =
  | { ok: true; next: number }
  | { ok: false; error: 'bad_number' | 'used' | 'failed'; highestUsed?: number }

/**
 * Settings → Ticket numbers: where the shop's pawn (PT-) or buy (BT-)
 * numbers continue. The database refuses a number already printed and one
 * past six digits (ticket_counter_set_next, patches/0162); this only gives a
 * translated error first. Guard first, service role second (rule 10).
 */
export async function setNextTicketNumberAction(counter: TicketCounter, next: number): Promise<SetNextResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId } = await requireRoleInTenant(tenantId, [...TICKET_NUMBER_ROLES])

  if (counter !== 'loan_ticket' && counter !== 'buy_ticket') return { ok: false, error: 'failed' }
  if (!Number.isInteger(next) || next < 1 || next > TICKET_NUMBER_MAX) return { ok: false, error: 'bad_number' }

  const admin = createAdminClient()
  const { data: tenant } = await admin.from('tenants').select('has_pawn').eq('id', tenantId).maybeSingle()
  if (!tenant?.has_pawn) return { ok: false, error: 'failed' }

  const { error } = await admin.rpc('ticket_counter_set_next', {
    p_tenant: tenantId,
    p_counter: counter,
    p_next: next,
    p_actor: userId,
  })
  if (error) {
    const used = /ticket_number_used:(\d+)/.exec(error.message)
    if (used) return { ok: false, error: 'used', highestUsed: Number(used[1]) }
    if (error.message.includes('ticket_number_out_of_range')) return { ok: false, error: 'bad_number' }
    console.error('[settings.ticket-numbers]', error.message)
    return { ok: false, error: 'failed' }
  }
  revalidatePath('/settings/ticket-numbers')
  return { ok: true, next }
}
