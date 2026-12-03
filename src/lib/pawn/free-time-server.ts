/**
 * Free time on a pawn ticket — the ONE way it is written, for one ticket
 * (ticket page) or several of one customer at once (list → "Free time",
 * Eddy 2026-12-03). The caller has already checked 'pawn.free_time'.
 *
 *   planTicketFreeTime    reads the ticket's events, prices the gift
 *                         (planFreeTime) — writes nothing.
 *   commitTicketFreeTime  the waiver event, then the new due date, then audit.
 *
 * Several tickets: plan EVERY one first, write only when all are fine, so a
 * refusal (too long, closed) changes nothing.
 */

import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { logAudit } from '@/lib/audit'
import { planFreeTime, type ChargeModel } from '@/lib/pawn/math'
import { toMoney } from '@/lib/pos/cart'
import type { LoanStatus } from '@/types/database-aliases'

export type FreeTimeLoan = {
  id: string
  principal: number | string
  interest_rate_monthly: number | string
  min_monthly_charge: number | null
  due_date: string
}

export type TicketFreeTimePlan = { days: number; interest_waived: number; new_due_date: string }

export async function planTicketFreeTime(args: {
  supabase: SupabaseClient<Database>
  tenantId: string
  loan: FreeTimeLoan
  charge: ChargeModel
  days: number
}): Promise<{ ok: true; plan: TicketFreeTimePlan } | { error: 'generic' | 'too_long' }> {
  // What was paid toward the loan: the charge forgiven is the one on the
  // balance still owed.
  const { data: paidEvents, error } = await args.supabase
    .from('loan_events')
    .select('id, reverses_event_id, principal_paid, interest_paid, fees_paid, interest_waived, occurred_at')
    .eq('loan_id', args.loan.id)
    .eq('tenant_id', args.tenantId)
  if (error) {
    console.error('[pawn.freeTime] events read failed', args.loan.id, error.message)
    return { error: 'generic' }
  }
  const plan = planFreeTime(
    {
      principal: toMoney(args.loan.principal),
      monthlyRate: toMoney(args.loan.interest_rate_monthly),
      minMonthlyCharge: args.loan.min_monthly_charge,
      dueDate: args.loan.due_date,
      events: paidEvents ?? [],
      charge: args.charge,
    },
    args.days,
  )
  if (!plan) return { error: 'too_long' }
  return { ok: true, plan }
}

export async function commitTicketFreeTime(args: {
  supabase: SupabaseClient<Database>
  tenantId: string
  userId: string
  loan: FreeTimeLoan
  plan: TicketFreeTimePlan
  notes: string | null | undefined
  /** Given together with other tickets of the customer (audit only). */
  together?: ReadonlyArray<string>
}): Promise<{ ok: true } | { error: 'generic' | 'due_date_not_moved' }> {
  const { supabase, tenantId, userId, loan, plan } = args
  // The gift first, then the date: if the second step failed, the customer
  // would still not be charged for time a manager gave them.
  const { error: evErr } = await supabase.from('loan_events').insert({
    loan_id: loan.id,
    tenant_id: tenantId,
    event_type: 'extension',
    amount: null,
    principal_paid: 0,
    interest_paid: 0,
    fees_paid: 0,
    interest_waived: plan.interest_waived,
    payment_method: null,
    new_due_date: plan.new_due_date,
    previous_due_date: loan.due_date,
    notes: args.notes ?? null,
    performed_by: userId,
  })
  if (evErr) {
    console.error('[pawn.freeTime] waiver event insert failed', loan.id, evErr.message)
    return { error: 'generic' }
  }

  // The print-immutability trigger lets due_date change only while the
  // status is 'extended'.
  const { error: upErr } = await supabase
    .from('loans')
    .update({ due_date: plan.new_due_date, status: 'extended' as LoanStatus, updated_by: userId })
    .eq('id', loan.id)
    .eq('tenant_id', tenantId)
  if (upErr) {
    console.error('[pawn.freeTime] loan update failed after the waiver', loan.id, upErr.message)
    return { error: 'due_date_not_moved' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'loans',
    recordId: loan.id,
    changes: {
      kind: 'free_time',
      days: plan.days,
      interest_waived: plan.interest_waived,
      old_due_date: loan.due_date,
      new_due_date: plan.new_due_date,
      notes: args.notes ?? null,
      ...(args.together?.length ? { together_with: args.together } : {}),
    },
  })
  return { ok: true }
}
