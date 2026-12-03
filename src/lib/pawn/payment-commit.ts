import 'server-only'

import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { logAudit } from '@/lib/audit'
import { chargeModelOf } from '@/lib/jurisdictions/rules'
import { payoffFromLoan, planLoanPayment, toMoney } from '@/lib/pawn/math'
import { activePoliceHolds } from '@/lib/pawn/police-hold'
import { needsFirearmCheck } from '@/lib/ffl/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordEarnLoanInterest, maybeCreditReferral } from '@/lib/loyalty/events'
import type { LoanRow, LoanStatus, PaymentMethod } from '@/types/database-aliases'

/**
 * The ONE way a pawn payment is priced and booked (CLAUDE.md rule 25):
 * planPayment → commitPayment. Record payment, Pay together and the card
 * reader (lib/pos/reader-charges-server.ts) all go through here.
 * Callers guard the role FIRST. `supabase` is the signed-in user's client at
 * the counter, or the service-role client when the Stripe webhook books a
 * reader payment the counter did not see.
 */

/** The loan columns a payment reads. */
export const PAYMENT_LOAN_COLUMNS =
  'id, tenant_id, customer_id, principal, interest_rate_monthly, min_monthly_charge, issue_date, due_date, term_days, status, is_printed'
export type ScopedLoan = Pick<
  LoanRow,
  'id' | 'tenant_id' | 'customer_id' | 'principal' | 'interest_rate_monthly' | 'min_monthly_charge' | 'issue_date' | 'due_date' | 'term_days' | 'status' | 'is_printed'
>
type Db = SupabaseClient<Database>
export type OkPlan = Extract<ReturnType<typeof planLoanPayment>, { ok: true }>
export type PaymentResult = {
  error?: string
  ok?: boolean
  /** The payment just recorded: the screen prints its receipt. */
  eventId?: string
}

export function isTerminalStatus(status: LoanStatus): boolean {
  return status === 'redeemed' || status === 'forfeited' || status === 'voided'
}

/** One ticket's part of a payment, as the server takes it. */
export type PaymentRequest = {
  amount: number
  payment_method: PaymentMethod
  fees_paid: number
  periods: number
  new_due_date?: string
  notes?: string | null
  /**
   * Owner / manager override: principal before interest (planLoanPayment's
   * principalFirst). The CALLER checks permission pawn.principal_first before setting it.
   */
  principal_first?: boolean
}

/**
 * What a payment on this loan does, read by the server against the loan's
 * live events: the split and the new due date are decided here and never
 * taken from the browser (planLoanPayment). Writes nothing.
 */
export async function planPayment(args: {
  supabase: Db
  loan: ScopedLoan
  today: string
  charge: ReturnType<typeof chargeModelOf>
  input: PaymentRequest
}): Promise<{ plan: OkPlan } | { error: string }> {
  const { supabase, loan, today, charge, input: v } = args
  if (isTerminalStatus(loan.status as LoanStatus)) {
    return { error: 'terminal_status' }
  }
  const { data: priorEvents, error: priorErr } = await supabase
    .from('loan_events')
    .select('id, reverses_event_id, principal_paid, interest_paid, fees_paid, interest_waived, occurred_at')
    .eq('loan_id', loan.id)
  if (priorErr) return { error: 'payoff_unavailable' }
  const plan = planLoanPayment({
    principal: toMoney(loan.principal),
    monthlyRate: toMoney(loan.interest_rate_monthly),
    minMonthlyCharge: loan.min_monthly_charge,
    issueDate: loan.issue_date,
    dueDate: loan.due_date,
    events: priorEvents ?? [],
    charge,
    today,
    periods: v.periods,
    newDueDate: v.new_due_date ?? null,
    amount: v.amount,
    // The fee field is OFF until Eddy confirms which fees § 539.001 allows
    // (CLAUDE.md rule 25). The form sends 0; a fee posted any other way is
    // ignored here, the one place a payment is priced — the whole amount
    // goes to interest and principal. commitPayment books plan.fees_paid.
    fees: 0,
    principalFirst: v.principal_first === true,
  })
  if (!plan.ok) {
    return {
      error:
        plan.reason === 'extension_underpaid'
          ? `extension_underpaid:${(plan.needed ?? 0).toFixed(2)}`
          : plan.reason,
    }
  }
  // A payment that would redeem a ticket under police hold is refused
  // before anything is written (patches/0157 refuses the status too).
  if (plan.closes && (await activePoliceHolds(loan.tenant_id, loan.id)).length > 0) {
    return { error: 'police_hold' }
  }
  // A firearm comes out only after the pledgor's Form 4473 + NICS are on the
  // ticket (patches/0158 refuses the redemption too).
  if (plan.closes && (await needsFirearmCheck(loan.tenant_id, loan.id))) {
    return { error: 'ffl_4473_required' }
  }
  return { plan }
}

/**
 * Write a planned payment: the payment event, then what it did to the
 * ticket (redeemed / due date moved / partly paid), the audit row and the
 * loyalty earn. `groupId` links the payments of one "Pay together".
 */
export async function commitPayment(args: {
  supabase: Db
  userId: string
  tenantId: string
  loan: ScopedLoan
  today: string
  charge: ReturnType<typeof chargeModelOf>
  input: PaymentRequest
  plan: OkPlan
  groupId: string | null
}): Promise<PaymentResult> {
  const { supabase, userId, tenantId, loan, today, charge, input: v, plan, groupId } = args
  const loanForPayoff = {
    principal: loan.principal,
    interest_rate_monthly: loan.interest_rate_monthly,
    issue_date: loan.issue_date,
    min_monthly_charge: loan.min_monthly_charge,
  }

  // Insert event.
  const { data: paymentEvent, error: evErr } = await supabase
    .from('loan_events')
    .insert({
      loan_id: loan.id,
      tenant_id: tenantId,
      event_type: 'payment',
      amount: v.amount,
      principal_paid: plan.principal_paid,
      interest_paid: plan.interest_paid,
      fees_paid: plan.fees_paid,
      payment_method: v.payment_method,
      notes: v.notes,
      performed_by: userId,
      payment_group_id: groupId,
    })
    .select('id')
    .single()
  if (evErr || !paymentEvent) {
    console.error('[pawn.payment] payment event insert failed', loan.id, evErr?.message)
    return { error: 'generic' }
  }

  // Recompute payoff to decide next status.
  const { data: events, error: eventsErr } = await supabase
    .from('loan_events')
    .select('id, reverses_event_id, principal_paid, interest_paid, fees_paid, interest_waived, occurred_at')
    .eq('loan_id', loan.id)
  // The money is already on the ticket. Never decide from an empty list: a
  // failed read would leave a paid-off loan open and say all went well.
  if (eventsErr) {
    console.error('[pawn.payment] events re-read failed after payment', loan.id, eventsErr.message)
    revalidatePath(`/pawn/${loan.id}`)
    return {
      error: plan.new_due_date ? 'due_date_not_moved' : 'status_not_updated',
      eventId: paymentEvent.id,
    }
  }
  const payoff = payoffFromLoan(loanForPayoff, events ?? [], today, charge)

  let newStatus: LoanStatus = loan.status as LoanStatus
  let newDueDate: string | null = null
  // Closed when nothing of the loan is left — not when the payoff is 0: a
  // customer who paid interest ahead can owe $0 today on an open loan.
  if (payoff.principalOutstanding <= 0) {
    newStatus = 'redeemed'
    const { error: redErr } = await supabase.from('loan_events').insert({
      loan_id: loan.id,
      tenant_id: tenantId,
      event_type: 'redemption',
      amount: null,
      principal_paid: 0,
      interest_paid: 0,
      fees_paid: 0,
      payment_method: null,
      performed_by: userId,
    })
    // A ticket marked redeemed with no redemption line cannot have its
    // closing payment voided later (planPaymentVoid) and is missing from the
    // redemption counts: stop here and say the ticket did not close.
    if (redErr) {
      console.error('[pawn.payment] redemption event insert failed after payment', loan.id, redErr.message)
      revalidatePath(`/pawn/${loan.id}`)
      return { error: 'status_not_updated', eventId: paymentEvent.id }
    }
  } else if (plan.new_due_date) {
    // The print-immutability trigger lets due_date change only while the
    // status is 'extended'.
    newStatus = 'extended'
    newDueDate = plan.new_due_date
  } else if (newStatus === 'active') {
    newStatus = 'partial_paid'
  }

  const { error: upErr } = await supabase
    .from('loans')
    .update(
      newDueDate
        ? { status: newStatus, due_date: newDueDate, updated_by: userId }
        : { status: newStatus, updated_by: userId },
    )
    .eq('id', loan.id)
    .eq('tenant_id', tenantId)
  // The money is already on the ticket. Say exactly what did not happen.
  if (upErr) {
    console.error('[pawn.payment] loan update failed after payment', loan.id, upErr.message)
    revalidatePath(`/pawn/${loan.id}`)
    return {
      error: newDueDate ? 'due_date_not_moved' : 'status_not_updated',
      eventId: paymentEvent.id,
    }
  }

  if (newDueDate) {
    // Written after its payment: the receipt reads the new due date from
    // the extension that follows a payment.
    const { error: extErr } = await supabase.from('loan_events').insert({
      loan_id: loan.id,
      tenant_id: tenantId,
      event_type: 'extension',
      amount: null,
      principal_paid: 0,
      interest_paid: 0,
      fees_paid: 0,
      payment_method: null,
      new_due_date: newDueDate,
      previous_due_date: loan.due_date,
      performed_by: userId,
    })
    if (extErr) {
      console.error('[pawn.payment] extension event insert failed', loan.id, extErr.message)
    }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'loans',
    recordId: loan.id,
    changes: {
      kind: newDueDate ? 'payment_extension' : 'payment',
      amount: v.amount,
      principal_paid: plan.principal_paid,
      interest_paid: plan.interest_paid,
      fees_paid: plan.fees_paid,
      payment_method: v.payment_method,
      periods: newDueDate ? plan.periods : 0,
      // A date the clerk picked shows as 0 periods and its days.
      move_days: newDueDate ? plan.move_days : 0,
      ...(v.principal_first ? { principal_first: true } : {}),
      old_due_date: loan.due_date,
      new_due_date: newDueDate,
      new_status: newStatus,
      ...(groupId ? { payment_group_id: groupId } : {}),
    },
  })

  // ── Loyalty earn on interest paid (gated) ──────────────────────────────
  if (loan.customer_id && plan.interest_paid > 0) {
    const admin = createAdminClient()
    const { data: settings } = await admin
      .from('settings')
      .select(
        'loyalty_enabled, loyalty_earn_rate_loan_interest, loyalty_referral_bonus',
      )
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (settings?.loyalty_enabled) {
      await recordEarnLoanInterest({
        admin,
        tenantId,
        customerId: loan.customer_id,
        loanEventId: paymentEvent.id,
        interestPaid: plan.interest_paid,
        rate: Number(settings.loyalty_earn_rate_loan_interest),
      })
      await maybeCreditReferral({
        admin,
        tenantId,
        customerId: loan.customer_id,
        bonusPoints: settings.loyalty_referral_bonus,
      })
    }
  }

  revalidatePath(`/pawn/${loan.id}`)
  revalidatePath('/pawn')
  return { ok: true, eventId: paymentEvent.id }
}

export type PayTogetherOutcome =
  | { ok: true; groupId: string }
  /** A ticket the server would not take: nothing was written. */
  | { refused: { loanId: string; error: string } }
  /** Stopped part way: these tickets were paid (one group). */
  | { error: 'partly_saved'; savedLoanIds: string[]; groupId?: string }

/**
 * Several tickets of one customer in one visit (Pay together, patches/0112):
 * EVERY ticket is planned first — one refusal writes nothing — then each is
 * committed with one `payment_group_id`. Pay together at the counter
 * (recordPaymentsAction) and on the card reader both go through here.
 * The caller has checked the role, and that the loans are one customer's.
 */
export async function payLoansTogether(args: {
  supabase: Db
  userId: string
  tenantId: string
  loans: ScopedLoan[]
  requests: PaymentRequest[]
  today: string
  charge: ReturnType<typeof chargeModelOf>
}): Promise<PayTogetherOutcome> {
  const { supabase, userId, tenantId, today, charge } = args
  const plans: Array<{ loan: ScopedLoan; req: PaymentRequest; plan: OkPlan }> = []
  for (let i = 0; i < args.loans.length; i++) {
    const planned = await planPayment({ supabase, loan: args.loans[i], today, charge, input: args.requests[i] })
    if ('error' in planned) return { refused: { loanId: args.loans[i].id, error: planned.error } }
    plans.push({ loan: args.loans[i], req: args.requests[i], plan: planned.plan })
  }

  const groupId = crypto.randomUUID()
  const saved: string[] = []
  for (const { loan, req, plan } of plans) {
    const res = await commitPayment({ supabase, userId, tenantId, loan, today, charge, input: req, plan, groupId })
    // The payment event is written first: a later step failing still means
    // this ticket was paid.
    if (res.eventId) saved.push(loan.id)
    if (res.error) {
      console.error('[pawn.payTogether] stopped part way', loan.id, res.error)
      return { error: 'partly_saved', savedLoanIds: saved, groupId: saved.length ? groupId : undefined }
    }
  }
  return { ok: true, groupId }
}
