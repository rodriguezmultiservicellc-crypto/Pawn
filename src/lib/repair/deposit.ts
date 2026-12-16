import 'server-only'

import { logAudit } from '@/lib/audit'
import type { requirePermission } from '@/lib/supabase/guards'
import type { PaymentMethod } from '@/types/database-aliases'
import { computeBalanceDue, r4 } from './billing'
import { cardIdGate, recordCardIdCheck } from '@/lib/pos/card-id-server'

type StaffClient = Awaited<ReturnType<typeof requirePermission>>['supabase']

/**
 * Book a repair ticket's deposit — the ONE way money taken as a deposit is
 * written: "Collect deposit" on the ticket page and the Deposit box of New
 * repair ticket (Eddy, 2026-12-11: that box recorded nothing).
 *
 * `amount` is the deposit the ticket should SHOW. The money that moved now is
 * only the difference from the deposit already on it: the drawer adds up every
 * event amount (`loadDrawerCash`, rule 24), so booking the full amount again
 * would count the first deposit twice. A correction downward is a negative
 * amount — money handed back.
 *
 * The caller has checked the permission and that the ticket is not locked.
 */
export async function collectRepairDeposit(args: {
  supabase: StaffClient
  tenantId: string
  userId: string
  ticket: { id: string; quote_amount: number | string | null; deposit_amount: number | string | null }
  amount: number
  method: PaymentMethod
  notes: string | null
  /** The ticket's customer — a card deposit over the store's ID limit needs
   *  their ID on file (patches/0284). REQUIRED so no caller skips it. */
  customerId: string | null
}): Promise<{ ok: true } | { error: string }> {
  const { supabase, tenantId, userId, ticket } = args
  const prevDeposit = Number(ticket.deposit_amount ?? 0)
  const moved = r4(args.amount - prevDeposit)

  // ID for card payments: only money taken now on a card counts.
  const idGate =
    args.method === 'card' && moved > 0
      ? await cardIdGate({ tenantId, userId, kind: 'repair', customerId: args.customerId, cardAmount: moved })
      : ({ ok: true, pass: null } as const)
  if (!idGate.ok) return { error: idGate.error }

  // What the ticket shows now, to put back if the event cannot be written.
  const { data: before, error: beforeErr } = await supabase
    .from('repair_tickets')
    .select('deposit_collected_at, balance_due')
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (beforeErr || !before) return { error: beforeErr?.message ?? 'not_found' }

  const balance = computeBalanceDue({ quote: ticket.quote_amount, deposit: args.amount })

  // Only from the deposit just read: a second press of the button (or
  // another clerk) finds it changed and books nothing.
  const { data: saved, error } = await supabase
    .from('repair_tickets')
    .update({
      deposit_amount: args.amount,
      deposit_collected_at: new Date().toISOString(),
      balance_due: balance,
      updated_by: userId,
    })
    .eq('id', ticket.id)
    .eq('tenant_id', tenantId)
    .eq('deposit_amount', prevDeposit)
    .select('id')
  if (error) return { error: error.message }
  if ((saved ?? []).length === 0) return { error: 'illegalTransition' }

  if (moved !== 0) {
    const { error: eventErr } = await supabase.from('repair_ticket_events').insert({
      ticket_id: ticket.id,
      tenant_id: tenantId,
      event_type: 'note',
      amount: moved,
      // Money taken: the drawer close reads it by this (patches/0113).
      payment_method: args.method,
      notes:
        (prevDeposit === 0
          ? `Deposit collected (${args.method})`
          : `Deposit changed ${prevDeposit} → ${args.amount} (${args.method})`) +
        (args.notes ? ` — ${args.notes}` : ''),
      performed_by: userId,
    })
    if (eventErr) {
      // Without the event the drawer never hears of this money: the
      // deposit goes back to what it was and the clerk is told.
      console.error('[repair.deposit] event insert failed', eventErr.message)
      const { error: backErr } = await supabase
        .from('repair_tickets')
        .update({
          deposit_amount: prevDeposit,
          deposit_collected_at: before.deposit_collected_at,
          balance_due: before.balance_due,
          updated_by: userId,
        })
        .eq('id', ticket.id)
        .eq('tenant_id', tenantId)
      if (backErr) {
        console.error('[repair.deposit] deposit not put back', ticket.id, backErr.message)
      }
      return { error: eventErr.message }
    }
    await recordCardIdCheck({ tenantId, userId, pass: idGate.pass, recordId: ticket.id, paymentRef: `repair:${ticket.id}:deposit` })
  }

  await logAudit({
    tenantId,
    userId,
    action: 'collect_deposit',
    tableName: 'repair_tickets',
    recordId: ticket.id,
    changes: {
      deposit_amount: args.amount,
      previous_deposit_amount: prevDeposit,
      payment_method: args.method,
    },
  })
  return { ok: true }
}
