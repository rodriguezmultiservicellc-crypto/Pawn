'use server'

import { fillVoidReason } from '@/lib/voids/reason-server'

import { purityForInventory } from '@/lib/spot-prices/purity'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import type { PermissionKey } from '@/lib/permissions/catalog'
import {
  loanForfeitSchema,
  loanFreeTimeSchema,
  loanPaymentSchema,
  loanPaymentsSchema,
  loanPaymentVoidSchema,
  loanVoidSchema,
  loanFreeTimeTogetherSchema,
} from '@/lib/validations/loan'
import { logAudit } from '@/lib/audit'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { chargeModelOf, loanForfeitEligibility, todayInTimezone } from '@/lib/jurisdictions/rules'
import {
  payoffFromLoan,
  planFreeTime,
  toMoney,
} from '@/lib/pawn/math'
import { inventoryDetailsFromCollateral } from '@/lib/pawn/forfeit-inventory'
import { firearmInventoryFields } from '@/lib/ffl/firearm'
import { activePoliceHolds } from '@/lib/pawn/police-hold'
import { needsFirearmCheck } from '@/lib/ffl/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  recordEarnClawback,
  recordEarnLoanInterest,
  maybeCreditReferral,
} from '@/lib/loyalty/events'
import { planFreeTimeVoid, planPaymentVoid } from '@/lib/pawn/payment-void'
import { commitTicketFreeTime, planTicketFreeTime, type TicketFreeTimePlan } from '@/lib/pawn/free-time-server'
import {
  commitPayment,
  isTerminalStatus,
  payLoansTogether,
  planPayment,
  type PaymentRequest,
} from '@/lib/pawn/payment-commit'
import { startTicketReaderCharge, type StartTicketReaderResult } from '@/lib/pos/reader-charges-server'
import { cardIdGate, recordCardIdCheck } from '@/lib/pos/card-id-server'
import type { LoanStatus, PaymentMethod } from '@/types/database-aliases'
import { allPhotoPaths } from '@/lib/uploads/intake-photos'
import { requireOpenRegister } from '@/lib/pos/registers-server'
import { registerClosedCode } from '@/lib/pos/register-errors'

export type ActionResult = {
  error?: string
  ok?: boolean
  /** The payment just recorded: the screen prints its receipt. */
  eventId?: string
}

/**
 * Look up a loan and the tenant scope, then verify the permission at that
 * tenant (patches/0191). `principalFirst` also requires
 * 'pawn.principal_first' — the owner / manager override.
 */
async function resolveLoanScope(
  loanId: string,
  key: PermissionKey = 'pawn.tickets',
  principalFirst = false,
) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: loan } = await ctx.supabase
    .from('loans')
    .select(
      'id, tenant_id, customer_id, principal, interest_rate_monthly, min_monthly_charge, issue_date, due_date, term_days, status, is_printed',
    )
    .eq('id', loanId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!loan) redirect('/pawn')
  // Module gate, as the ticket page does (rule 16): no pawn action in a shop
  // whose pawn module is off, whatever the browser posts.
  const { data: tenant } = await ctx.supabase
    .from('tenants')
    .select('has_pawn')
    .eq('id', loan.tenant_id)
    .maybeSingle()
  if (!tenant?.has_pawn) redirect('/dashboard')
  const { supabase, userId, permissions } = await requirePermission(loan.tenant_id, key)
  if (principalFirst && !permissions.has('pawn.principal_first')) redirect('/no-tenant')
  return { loan, supabase, userId, tenantId: loan.tenant_id }
}



/**
 * A pawn payment is money into the drawer that takes pawn money: refused
 * while it is closed (patches/0189; Eddy, 2026-12-02). Null = open.
 */
async function pawnDrawerClosed(tenantId: string): Promise<string | null> {
  const drawer = await requireOpenRegister(tenantId, 'pawn')
  return drawer.ok ? null : registerClosedCode(drawer.registerName)
}
// ── Payment (which may move the due date) ───────────────────────────────────

/**
 * Take a payment on a loan. Paying and extending are one act: the clerk says
 * how many periods the payment moves the due date (0 = it stays) and the
 * server decides everything else — the interest / principal split and the
 * new date, counted from the loan's CURRENT due date (planLoanPayment). The
 * date never moves on interest that was not paid.
 */
export async function recordPaymentAction(
  formData: FormData,
): Promise<ActionResult> {
  const loanIdRaw = formData.get('loan_id')
  if (typeof loanIdRaw !== 'string' || !loanIdRaw)
    return { error: 'missing_loan_id' }

  const parsed = loanPaymentSchema.safeParse({
    loan_id: loanIdRaw,
    amount: formData.get('amount'),
    payment_method: formData.get('payment_method') ?? 'cash',
    fees_paid: formData.get('fees_paid'),
    periods: formData.get('periods') ?? 0,
    new_due_date: formData.get('new_due_date') ?? undefined,
    notes: formData.get('notes'),
    principal_first: formData.get('principal_first') ?? false,
  })
  if (!parsed.success) {
    const feesIssue = parsed.error.issues.some(
      (i) => i.message === 'fees_exceed_amount',
    )
    return { error: feesIssue ? 'fees_exceed_amount' : 'validation_failed' }
  }
  const v = parsed.data

  // Principal before interest is an owner / manager override.
  const { loan, supabase, userId, tenantId } = await resolveLoanScope(
    v.loan_id,
    'pawn.tickets',
    v.principal_first,
  )
  const closedDrawer = await pawnDrawerClosed(tenantId)
  if (closedDrawer) return { error: closedDrawer }
  // The shop's day and the jurisdiction's way of charging — never UTC,
  // never a constant.
  const rules = await loadTenantRules(supabase, tenantId)
  const today = todayInTimezone(rules.timezone)
  const charge = chargeModelOf(rules)

  const planned = await planPayment({ supabase, loan, today, charge, input: v })
  if ('error' in planned) return { error: planned.error }
  // ID for card payments (patches/0284): a card run on the card machine.
  const idGate =
    v.payment_method === 'card'
      ? await cardIdGate({ tenantId, userId, kind: 'loan', customerId: loan.customer_id, cardAmount: v.amount })
      : ({ ok: true, pass: null } as const)
  if (!idGate.ok) return { error: idGate.error }
  const done = await commitPayment({ supabase, userId, tenantId, loan, today, charge, input: v, plan: planned.plan, groupId: null })
  if (!done.error) await recordCardIdCheck({ tenantId, userId, pass: idGate.pass, recordId: loan.id, paymentRef: `loan:${loan.id}:card_machine` })
  return done
}

/**
 * The same payment, charged on the shop's card reader (patches/0184). Priced
 * here first — a payment Record payment would refuse is refused before the
 * card is touched — then handed to the reader. Nothing is on the ticket until
 * the card is approved: reader-charges-server books it then, through
 * planPayment → commitPayment again.
 */
export async function startPaymentOnReaderAction(formData: FormData): Promise<StartTicketReaderResult> {
  const loanIdRaw = formData.get('loan_id')
  if (typeof loanIdRaw !== 'string' || !loanIdRaw) return { ok: false, error: 'missing_loan_id' }
  const parsed = loanPaymentSchema.safeParse({
    loan_id: loanIdRaw,
    amount: formData.get('amount'),
    payment_method: 'card',
    fees_paid: 0,
    periods: formData.get('periods') ?? 0,
    new_due_date: formData.get('new_due_date') ?? undefined,
    notes: formData.get('notes'),
    principal_first: formData.get('principal_first') ?? false,
  })
  if (!parsed.success) return { ok: false, error: 'validation_failed' }
  const v = parsed.data

  const { loan, supabase, userId, tenantId } = await resolveLoanScope(
    v.loan_id,
    'pawn.tickets',
    v.principal_first,
  )
  const closedDrawer = await pawnDrawerClosed(tenantId)
  if (closedDrawer) return { ok: false, error: closedDrawer }
  const rules = await loadTenantRules(supabase, tenantId)
  const today = todayInTimezone(rules.timezone)
  const charge = chargeModelOf(rules)
  const planned = await planPayment({ supabase, loan, today, charge, input: v })
  if ('error' in planned) return { ok: false, error: planned.error }

  const { data: t } = await supabase.from('loans').select('ticket_number').eq('id', loan.id).maybeSingle()
  return startTicketReaderCharge({
    tenantId,
    userId,
    kind: 'loan_payment',
    loanId: loan.id,
    amount: v.amount,
    request: { periods: v.periods, new_due_date: v.new_due_date ?? null, notes: v.notes ?? null, principal_first: v.principal_first },
    // Stripe shows just the ticket number (Eddy, 2026-12-02).
    description: t?.ticket_number ?? loan.id,
    cardId: { kind: 'loan', customerId: loan.customer_id },
  })
}

type LoanScope = Awaited<ReturnType<typeof resolveLoanScope>>

// ── Pay together: several tickets of one customer in one visit ──────────────

export type PayTogetherResult = {
  ok?: boolean
  /** The combined receipt reads the payments by this id. */
  groupId?: string
  /** A ticket the server refused, with why — nothing was written. */
  refused?: { loanId: string; error: string }
  /** Set when a write failed part way: these tickets WERE paid. */
  savedLoanIds?: string[]
  error?: string
}

/**
 * Take a payment on several tickets of the same customer at once: one
 * payment method, one receipt. Each ticket gets its own payment event, split
 * and due-date move, decided by the same planPayment / commitPayment as a
 * single payment.
 *
 * Every ticket is planned BEFORE anything is written: one ticket that would
 * be refused (underpaid move, more than its payoff, closed) refuses the
 * whole visit and nothing is saved. A database failure part way through
 * cannot be undone from here, so it says exactly which tickets were paid.
 */
export async function recordPaymentsAction(input: unknown): Promise<PayTogetherResult> {
  const parsed = loanPaymentsSchema.safeParse(input)
  if (!parsed.success) {
    const feesIssue = parsed.error.issues.some((i) => i.message === 'fees_exceed_amount')
    return { error: feesIssue ? 'fees_exceed_amount' : 'validation_failed' }
  }
  const v = parsed.data
  const ids = v.payments.map((p) => p.loan_id)
  if (new Set(ids).size !== ids.length) return { error: 'validation_failed' }

  const scopes: LoanScope[] = []
  for (const id of ids) scopes.push(await resolveLoanScope(id))
  const { supabase, userId, tenantId } = scopes[0]
  // One customer, one shop: the receipt is that customer's.
  if (scopes.some((s) => s.tenantId !== tenantId || s.loan.customer_id !== scopes[0].loan.customer_id)) {
    return { error: 'mixed_customers' }
  }
  const closedDrawer = await pawnDrawerClosed(tenantId)
  if (closedDrawer) return { error: closedDrawer }

  const rules = await loadTenantRules(supabase, tenantId)
  const today = todayInTimezone(rules.timezone)
  const charge = chargeModelOf(rules)

  const requests: PaymentRequest[] = v.payments.map((p) => ({
    amount: p.amount,
    payment_method: v.payment_method,
    fees_paid: p.fees_paid,
    periods: p.periods,
    new_due_date: p.new_due_date,
    notes: v.notes,
  }))
  // ID for card payments (patches/0284): a card run on the card machine.
  const idGate =
    v.payment_method === 'card'
      ? await cardIdGate({
          tenantId,
          userId,
          kind: 'loan',
          customerId: scopes[0].loan.customer_id,
          cardAmount: v.payments.reduce((s, p) => s + p.amount, 0),
        })
      : ({ ok: true, pass: null } as const)
  if (!idGate.ok) return { error: idGate.error }

  const out = await payLoansTogether({
    supabase,
    userId,
    tenantId,
    loans: scopes.map((sc) => sc.loan),
    requests,
    today,
    charge,
  })
  if ('refused' in out) return { refused: out.refused }
  if ('error' in out) return out
  await recordCardIdCheck({ tenantId, userId, pass: idGate.pass, recordId: null, paymentRef: `loan_payment_group:${out.groupId}` })

  revalidatePath('/pawn')
  return { ok: true, groupId: out.groupId }
}

/**
 * The same visit on the shop's card reader as ONE card charge (patches/0186).
 * Every ticket is priced here first — a visit Pay together would refuse is
 * refused before the card is touched — then sent. Nothing is on any ticket
 * until the card is approved; then reader-charges-server books the visit
 * through payLoansTogether, like the counter.
 */
export async function startPayTogetherOnReaderAction(input: unknown): Promise<StartTicketReaderResult | { ok: false; error: string; refused?: { loanId: string; error: string } }> {
  const parsed = loanPaymentsSchema.safeParse({ ...(input as object), payment_method: 'card' })
  if (!parsed.success) return { ok: false, error: 'validation_failed' }
  const v = parsed.data
  const ids = v.payments.map((p) => p.loan_id)
  if (new Set(ids).size !== ids.length) return { ok: false, error: 'validation_failed' }

  const scopes: LoanScope[] = []
  for (const id of ids) scopes.push(await resolveLoanScope(id))
  const { supabase, userId, tenantId } = scopes[0]
  const customerId = scopes[0].loan.customer_id
  if (!customerId || scopes.some((sc) => sc.tenantId !== tenantId || sc.loan.customer_id !== customerId)) {
    return { ok: false, error: 'mixed_customers' }
  }
  const closedDrawer = await pawnDrawerClosed(tenantId)
  if (closedDrawer) return { ok: false, error: closedDrawer }

  const rules = await loadTenantRules(supabase, tenantId)
  const today = todayInTimezone(rules.timezone)
  const charge = chargeModelOf(rules)
  for (let i = 0; i < scopes.length; i++) {
    const p = v.payments[i]
    const planned = await planPayment({
      supabase,
      loan: scopes[i].loan,
      today,
      charge,
      input: { amount: p.amount, payment_method: 'card', fees_paid: p.fees_paid, periods: p.periods, new_due_date: p.new_due_date, notes: v.notes },
    })
    if ('error' in planned) return { ok: false, error: 'refused', refused: { loanId: p.loan_id, error: planned.error } }
  }

  const { data: nums } = await supabase.from('loans').select('id, ticket_number').in('id', ids)
  const numberOf = (id: string) => nums?.find((n) => n.id === id)?.ticket_number ?? id
  const total = Math.round(v.payments.reduce((sum, p) => sum + p.amount, 0) * 100) / 100
  return startTicketReaderCharge({
    tenantId,
    userId,
    kind: 'loan_group_payment',
    customerId,
    amount: total,
    request: {
      lines: v.payments.map((p) => ({
        loan_id: p.loan_id,
        amount: p.amount,
        periods: p.periods,
        new_due_date: p.new_due_date ?? null,
      })),
      notes: v.notes ?? null,
    },
    // Stripe shows just the ticket numbers (Eddy, 2026-12-02).
    description: ids.map(numberOf).join(', '),
    cardId: { kind: 'loan', customerId },
  })
}

// ── Free time (managers only)───────────────────────────────────────────────

/**
 * A manager gives a customer free time on a ticket: the due date moves, from
 * the loan's CURRENT due date, and the interest for those days is forgiven
 * (loan_events.interest_waived — a credit, never income). No money is taken.
 *
 * A clerk cannot do this: the role is checked here, whatever the page shows.
 * The days and the forgiven amount are worked out by the server
 * (planFreeTime); the browser only says how long.
 */
export async function giveFreeTimeAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = loanFreeTimeSchema.safeParse({
    loan_id: formData.get('loan_id'),
    quantity: formData.get('quantity'),
    unit: formData.get('unit'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { loan, supabase, userId, tenantId } = await resolveLoanScope(
    v.loan_id,
    'pawn.free_time',
  )
  if (isTerminalStatus(loan.status as LoanStatus)) {
    return { error: 'terminal_status' }
  }

  const rules = await loadTenantRules(supabase, tenantId)
  const charge = chargeModelOf(rules)
  const days = v.unit === 'periods' ? v.quantity * charge.periodDays : v.quantity
  const planned = await planTicketFreeTime({ supabase, tenantId, loan, charge, days })
  if ('error' in planned) return { error: planned.error }
  const done = await commitTicketFreeTime({ supabase, tenantId, userId, loan, plan: planned.plan, notes: v.notes })
  if ('error' in done) {
    revalidatePath(`/pawn/${loan.id}`)
    return { error: done.error }
  }

  revalidatePath(`/pawn/${loan.id}`)
  revalidatePath('/pawn')
  return { ok: true }
}

/**
 * Free time on SEVERAL tickets of one customer at once (list → select →
 * "Free time"; Eddy, 2026-12-03). Same gift as one ticket, the same length on
 * each. Every ticket is priced first; nothing is written unless all can take
 * it. Permission pawn.free_time.
 */
export type FreeTimeTogetherResult =
  | { ok: true; count: number }
  | { error: string; ticket?: string; done?: string[] }

export async function giveFreeTimeTogetherAction(input: unknown): Promise<FreeTimeTogetherResult> {
  const parsed = loanFreeTimeTogetherSchema.safeParse(input)
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data
  if (new Set(v.loan_ids).size !== v.loan_ids.length) return { error: 'validation_failed' }

  const scopes: LoanScope[] = []
  for (const id of v.loan_ids) scopes.push(await resolveLoanScope(id, 'pawn.free_time'))
  const { supabase, userId, tenantId } = scopes[0]
  if (scopes.some((s) => s.tenantId !== tenantId || s.loan.customer_id !== scopes[0].loan.customer_id)) {
    return { error: 'mixed_customers' }
  }
  const { data: nums } = await supabase.from('loans').select('id, ticket_number').in('id', v.loan_ids)
  const numberOf = (id: string) => nums?.find((n) => n.id === id)?.ticket_number ?? id

  const rules = await loadTenantRules(supabase, tenantId)
  const charge = chargeModelOf(rules)
  const days = v.unit === 'periods' ? v.quantity * charge.periodDays : v.quantity

  const plans: TicketFreeTimePlan[] = []
  for (const sc of scopes) {
    if (isTerminalStatus(sc.loan.status as LoanStatus)) return { error: 'terminal_status', ticket: numberOf(sc.loan.id) }
    const planned = await planTicketFreeTime({ supabase, tenantId, loan: sc.loan, charge, days })
    if ('error' in planned) return { error: planned.error, ticket: numberOf(sc.loan.id) }
    plans.push(planned.plan)
  }

  const done: string[] = []
  for (let i = 0; i < scopes.length; i++) {
    const loan = scopes[i].loan
    const res = await commitTicketFreeTime({
      supabase,
      tenantId,
      userId,
      loan,
      plan: plans[i],
      notes: v.notes,
      together: v.loan_ids.filter((id) => id !== loan.id).map(numberOf),
    })
    if ('error' in res) {
      revalidatePath('/pawn')
      return { error: res.error, ticket: numberOf(loan.id), done }
    }
    done.push(numberOf(loan.id))
    revalidatePath(`/pawn/${loan.id}`)
  }
  revalidatePath('/pawn')
  return { ok: true, count: done.length }
}

// ── Void ONE payment ────────────────────────────────────────────────────────

/** The database's refusals (trigger in patches/0104), as the screen's codes. */
const VOID_DB_ERRORS: ReadonlyArray<[string, string]> = [
  ['payment_void_imported', 'imported'],
  ['payment_void_online', 'online'],
  ['payment_void_not_exact', 'void_failed'],
  ['payment_void_other_loan', 'not_found'],
  ['payment_void_not_found', 'not_found'],
  ['payment_void_not_a_payment', 'not_a_payment'],
  ['payment_void_of_a_void', 'not_a_payment'],
  ['uq_loan_events_reverses', 'already_voided'],
]

/**
 * A manager voids ONE payment — the last one on the ticket. Nothing is
 * edited or deleted: a reversal row is written beside it (the same money,
 * negative), and for what the customer owes both are then ignored. The due
 * date goes back if that payment moved it, and a ticket that payment paid
 * off is open again.
 *
 * Owner / manager only, like free time: undoing a payment after the cash is
 * in the drawer is not a clerk's call. What it undoes is decided by
 * planPaymentVoid; the browser only says which payment and why.
 */
export async function voidPaymentAction(
  formData: FormData,
): Promise<ActionResult> {
  // Settings > General / 'settings.void_without_reason' (patches/0208).
  await fillVoidReason(formData)
  const parsed = loanPaymentVoidSchema.safeParse({
    loan_id: formData.get('loan_id'),
    event_id: formData.get('event_id'),
    reason: formData.get('reason'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { loan, supabase, userId, tenantId } = await resolveLoanScope(
    v.loan_id,
    'pawn.void_payment',
  )

  const { data: events, error: evErr } = await supabase
    .from('loan_events')
    .select(
      'id, event_type, occurred_at, amount, principal_paid, interest_paid, fees_paid, interest_waived, payment_method, new_due_date, previous_due_date, reverses_event_id, legacy_ref, stripe_session_id',
    )
    .eq('loan_id', loan.id)
    .eq('tenant_id', tenantId)
  if (evErr) return { error: 'void_failed' }

  const plan = planPaymentVoid({
    loan: {
      status: loan.status as LoanStatus,
      due_date: loan.due_date,
      issue_date: loan.issue_date,
      term_days: loan.term_days,
    },
    events: events ?? [],
    eventId: v.event_id,
  })
  if (!plan.ok) return { error: plan.reason }

  // 1. The reversal. From here on the payment no longer counts.
  const { data: reversal, error: revErr } = await supabase
    .from('loan_events')
    .insert({
      loan_id: loan.id,
      tenant_id: tenantId,
      event_type: 'payment',
      amount: plan.reversal.amount,
      principal_paid: plan.reversal.principal_paid,
      interest_paid: plan.reversal.interest_paid,
      fees_paid: plan.reversal.fees_paid,
      payment_method: plan.reversal.payment_method,
      reverses_event_id: v.event_id,
      notes: v.reason,
      performed_by: userId,
    })
    .select('id')
    .single()
  if (revErr || !reversal) {
    const hit = VOID_DB_ERRORS.find(([needle]) => revErr?.message?.includes(needle))
    console.error('[pawn.voidPayment] reversal refused', loan.id, revErr?.message)
    return { error: hit ? hit[1] : 'void_failed' }
  }

  // 2. The due date and the status that payment had set.
  const stepFailed = await restoreAfterVoid({
    supabase,
    userId,
    tenantId,
    loan,
    restoreDueDate: plan.restoreDueDate,
    newStatus: plan.newStatus,
    // The reversal of a payment carries no date: a row says the date went back.
    writeDateRow: true,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'loans',
    recordId: loan.id,
    changes: {
      kind: 'payment_void',
      voided_event_id: v.event_id,
      reversal_event_id: reversal.id,
      amount: -plan.reversal.amount,
      principal_paid: -plan.reversal.principal_paid,
      interest_paid: -plan.reversal.interest_paid,
      fees_paid: -plan.reversal.fees_paid,
      reason: v.reason,
      old_due_date: loan.due_date,
      restored_due_date: plan.restoreDueDate,
      reopened: plan.reopens,
      old_status: loan.status,
      new_status: stepFailed ? loan.status : plan.newStatus,
      incomplete: stepFailed,
    },
  })

  // Loyalty points earned on that payment's interest come back (gated: only
  // if any were written for it).
  if (loan.customer_id) {
    const admin = createAdminClient()
    const { data: earned } = await admin
      .from('loyalty_events')
      .select('points_delta')
      .eq('tenant_id', tenantId)
      .eq('customer_id', loan.customer_id)
      .eq('source_kind', 'loan_event')
      .eq('source_id', v.event_id)
      .eq('kind', 'earn_loan_interest')
      .maybeSingle()
    const points = Number(earned?.points_delta ?? 0)
    if (points > 0) {
      await recordEarnClawback({
        admin,
        tenantId,
        customerId: loan.customer_id,
        sourceKind: 'loan_event',
        sourceId: v.event_id,
        pointsToClaw: points,
        reason: 'loan_payment_voided',
      })
    }
  }

  revalidatePath(`/pawn/${loan.id}`)
  revalidatePath('/pawn')
  return stepFailed ? { error: stepFailed } : { ok: true }
}

/**
 * After a void (payment or free time): put the due date back and set the
 * status the ticket had. The money is already right when this runs, so a
 * failed step is reported exactly, never hidden.
 */
async function restoreAfterVoid(args: {
  supabase: LoanScope['supabase']
  userId: string
  tenantId: string
  loan: LoanScope['loan']
  restoreDueDate: string | null
  newStatus: LoanStatus
  /** Write an 'extension' row for the date going back (a free-time reversal is that row itself). */
  writeDateRow: boolean
}): Promise<'void_due_date_not_restored' | 'void_status_not_restored' | null> {
  const { supabase, userId, tenantId, loan } = args
  if (args.restoreDueDate) {
    // The print-immutability trigger lets due_date change only while the
    // status is 'extended'.
    const { error: dueErr } = await supabase
      .from('loans')
      .update({ status: 'extended' as LoanStatus, due_date: args.restoreDueDate, updated_by: userId })
      .eq('id', loan.id)
      .eq('tenant_id', tenantId)
    if (dueErr) {
      console.error('[pawn.void] due date not restored', loan.id, dueErr.message)
      return 'void_due_date_not_restored'
    }
    if (args.writeDateRow) {
      const { error: backErr } = await supabase.from('loan_events').insert({
        loan_id: loan.id,
        tenant_id: tenantId,
        event_type: 'extension',
        amount: null,
        principal_paid: 0,
        interest_paid: 0,
        fees_paid: 0,
        payment_method: null,
        new_due_date: args.restoreDueDate,
        previous_due_date: loan.due_date,
        performed_by: userId,
      })
      if (backErr) console.error('[pawn.void] due-date row insert failed', loan.id, backErr.message)
    }
  }
  const statusNow = args.restoreDueDate ? 'extended' : (loan.status as LoanStatus)
  if (args.newStatus !== statusNow) {
    const { error: stErr } = await supabase
      .from('loans')
      .update({ status: args.newStatus, updated_by: userId })
      .eq('id', loan.id)
      .eq('tenant_id', tenantId)
    if (stErr) {
      console.error('[pawn.void] status not restored', loan.id, stErr.message)
      return 'void_status_not_restored'
    }
  }
  return null
}

/**
 * Void free time (patches/0187; Eddy, 2026-12-02): a reversal row puts back
 * the interest it forgave and moves the due date back — the gift never
 * happened. Owner / chain_admin / manager with a reason, like giving it. Only
 * the last thing done on the ticket (planFreeTimeVoid).
 */
export async function voidFreeTimeAction(formData: FormData): Promise<ActionResult> {
  // Settings > General / 'settings.void_without_reason' (patches/0208).
  await fillVoidReason(formData)
  const parsed = loanPaymentVoidSchema.safeParse({
    loan_id: formData.get('loan_id'),
    event_id: formData.get('event_id'),
    reason: formData.get('reason'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { loan, supabase, userId, tenantId } = await resolveLoanScope(v.loan_id, 'pawn.free_time')
  const { data: events, error: evErr } = await supabase
    .from('loan_events')
    .select(
      'id, event_type, occurred_at, amount, principal_paid, interest_paid, fees_paid, interest_waived, payment_method, new_due_date, previous_due_date, reverses_event_id, legacy_ref, stripe_session_id',
    )
    .eq('loan_id', loan.id)
    .eq('tenant_id', tenantId)
  if (evErr) return { error: 'void_failed' }

  const plan = planFreeTimeVoid({
    loan: { status: loan.status as LoanStatus, due_date: loan.due_date, issue_date: loan.issue_date, term_days: loan.term_days },
    events: events ?? [],
    eventId: v.event_id,
  })
  if (!plan.ok) return { error: plan.reason }

  // 1. The reversal: the forgiven interest back, and the date it moved from.
  const { data: reversal, error: revErr } = await supabase
    .from('loan_events')
    .insert({
      loan_id: loan.id,
      tenant_id: tenantId,
      event_type: 'extension',
      amount: null,
      principal_paid: 0,
      interest_paid: 0,
      fees_paid: 0,
      interest_waived: -plan.waived,
      payment_method: null,
      new_due_date: plan.restoreDueDate,
      previous_due_date: loan.due_date,
      reverses_event_id: v.event_id,
      notes: v.reason,
      performed_by: userId,
    })
    .select('id')
    .single()
  if (revErr || !reversal) {
    console.error('[pawn.voidFreeTime] reversal refused', loan.id, revErr?.message)
    return { error: 'void_failed' }
  }

  // 2. The ticket's due date and status.
  const stepFailed = await restoreAfterVoid({
    supabase,
    userId,
    tenantId,
    loan,
    restoreDueDate: plan.restoreDueDate !== loan.due_date ? plan.restoreDueDate : null,
    newStatus: plan.newStatus,
    writeDateRow: false,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'loans',
    recordId: loan.id,
    changes: {
      kind: 'free_time_void',
      voided_event_id: v.event_id,
      reversal_event_id: reversal.id,
      interest_waived: plan.waived,
      reason: v.reason,
      old_due_date: loan.due_date,
      restored_due_date: plan.restoreDueDate,
      old_status: loan.status,
      new_status: stepFailed ? loan.status : plan.newStatus,
      incomplete: stepFailed,
    },
  })

  revalidatePath(`/pawn/${loan.id}`)
  revalidatePath('/pawn')
  return stepFailed ? { error: stepFailed } : { ok: true }
}

// ── Redeem (full payoff) ────────────────────────────────────────────────────

export async function redeemLoanAction(
  formData: FormData,
): Promise<ActionResult> {
  const loanId = formData.get('loan_id')
  if (typeof loanId !== 'string' || !loanId) return { error: 'missing_loan_id' }
  const methodRaw = String(formData.get('payment_method') ?? 'cash')
  const method: PaymentMethod =
    methodRaw === 'cash' ||
    methodRaw === 'card' ||
    methodRaw === 'check' ||
    methodRaw === 'other'
      ? methodRaw
      : 'cash'

  const { loan, supabase, userId, tenantId } = await resolveLoanScope(loanId)
  if (isTerminalStatus(loan.status as LoanStatus)) {
    return { error: 'terminal_status' }
  }
  // Police hold (patches/0157): no redemption, no forfeiture while held.
  if ((await activePoliceHolds(tenantId, loan.id)).length > 0) {
    return { error: 'police_hold' }
  }
  // Firearm: the pledgor's Form 4473 + NICS first (patches/0158).
  if (await needsFirearmCheck(tenantId, loan.id)) {
    return { error: 'ffl_4473_required' }
  }
  // The payoff is money into the drawer that takes pawn money, like every
  // other pawn payment (rule 24): refused while that register is closed.
  const closedDrawer = await pawnDrawerClosed(tenantId)
  if (closedDrawer) return { error: closedDrawer }

  const { data: events, error: eventsErr } = await supabase
    .from('loan_events')
    .select('id, reverses_event_id, principal_paid, interest_paid, fees_paid, interest_waived, occurred_at')
    .eq('loan_id', loan.id)
  // A failed read must not price the payoff as if nothing was ever paid.
  if (eventsErr) {
    console.error('[pawn.redeem] events read failed', loan.id, eventsErr.message)
    return { error: 'payoff_unavailable' }
  }
  // Interest is owed through the shop's day, not UTC's.
  const redeemRules = await loadTenantRules(supabase, tenantId)
  const payoff = payoffFromLoan(
    {
      principal: loan.principal,
      interest_rate_monthly: loan.interest_rate_monthly,
      issue_date: loan.issue_date,
      min_monthly_charge: loan.min_monthly_charge,
    },
    events ?? [],
    todayInTimezone(redeemRules.timezone),
    chargeModelOf(redeemRules),
  )

  // The payoff is the principal still owed plus the interest owed — or
  // LESS the interest the customer paid ahead and did not use, which this
  // event gives back as negative interest (§ 539.001(11)(c)).
  const split = {
    principal_paid: payoff.principalOutstanding,
    interest_paid: toMoney(payoff.payoff - payoff.principalOutstanding),
  }

  // ID for card payments (patches/0284): a card run on the card machine.
  const idGate =
    method === 'card'
      ? await cardIdGate({ tenantId, userId, kind: 'loan', customerId: loan.customer_id, cardAmount: payoff.payoff })
      : ({ ok: true, pass: null } as const)
  if (!idGate.ok) return { error: idGate.error }

  const { data: payoffEvent, error: payoffErr } = await supabase
    .from('loan_events')
    .insert({
      loan_id: loan.id,
      tenant_id: tenantId,
      event_type: 'payment',
      amount: payoff.payoff,
      principal_paid: split.principal_paid,
      interest_paid: split.interest_paid,
      fees_paid: 0,
      payment_method: method,
      performed_by: userId,
    })
    .select('id')
    .single()
  // No payment on the ticket, no redemption: never close a loan on money
  // that was not recorded.
  if (payoffErr || !payoffEvent) {
    console.error('[pawn.redeem] payoff event insert failed', loan.id, payoffErr?.message)
    return { error: 'generic' }
  }
  await recordCardIdCheck({ tenantId, userId, pass: idGate.pass, recordId: loan.id, paymentRef: `loan_event:${payoffEvent.id}` })

  // The money is on the ticket from here on. If either step below fails the
  // loan is still open: say so, never answer ok.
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
  if (redErr) {
    console.error('[pawn.redeem] redemption event insert failed after payment', loan.id, redErr.message)
    revalidatePath(`/pawn/${loan.id}`)
    return { error: 'status_not_updated' }
  }

  const { error: upErr } = await supabase
    .from('loans')
    .update({ status: 'redeemed' as LoanStatus, updated_by: userId })
    .eq('id', loan.id)
    .eq('tenant_id', tenantId)
  if (upErr) {
    console.error('[pawn.redeem] loan update failed after payment', loan.id, upErr.message)
    revalidatePath(`/pawn/${loan.id}`)
    return { error: 'status_not_updated' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'loans',
    recordId: loan.id,
    changes: {
      kind: 'redemption',
      payoff: payoff.payoff,
      interest_paid_ahead_credited: payoff.interestPaidAhead,
      payment_method: method,
    },
  })

  // ── Loyalty earn on interest paid + referral credit (gated) ────────────
  if (loan.customer_id && payoffEvent && split.interest_paid > 0) {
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
        loanEventId: payoffEvent.id,
        interestPaid: split.interest_paid,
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
  // The payoff payment's id: the page offers its receipt, as after any payment.
  return { ok: true, eventId: payoffEvent.id }
}

// ── Forfeit (-> inventory) ──────────────────────────────────────────────────

export async function forfeitLoanAction(
  formData: FormData,
): Promise<ActionResult> {
  const parsed = loanForfeitSchema.safeParse({
    loan_id: formData.get('loan_id'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { loan, supabase, userId, tenantId } = await resolveLoanScope(v.loan_id, 'pawn.forfeit')
  if (isTerminalStatus(loan.status as LoanStatus)) {
    return { error: 'terminal_status' }
  }
  // Police hold (patches/0157): no redemption, no forfeiture while held.
  if ((await activePoliceHolds(tenantId, loan.id)).length > 0) {
    return { error: 'police_hold' }
  }

  // Statutory grace (patches/0048): forfeiture only after maturity + grace,
  // evaluated in the shop's timezone. The loans trigger enforces the same.
  const rules = await loadTenantRules(supabase, tenantId)
  const eligibility = loanForfeitEligibility(rules, loan.due_date)
  if (!eligibility.eligible) {
    return { error: `forfeit_not_eligible_until:${eligibility.eligibleOn}` }
  }

  // Update loan -> forfeited.
  const { error: upErr } = await supabase
    .from('loans')
    .update({ status: 'forfeited' as LoanStatus, updated_by: userId })
    .eq('id', loan.id)
    .eq('tenant_id', tenantId)
  if (upErr) return { error: upErr.message }

  // Forfeit event.
  await supabase.from('loan_events').insert({
    loan_id: loan.id,
    tenant_id: tenantId,
    event_type: 'forfeiture',
    amount: null,
    principal_paid: 0,
    interest_paid: 0,
    fees_paid: 0,
    payment_method: null,
    notes: v.notes,
    performed_by: userId,
  })

  // Convert each collateral item into an inventory_items row + relink the
  // photo via inventory_item_photos.
  const { data: collateral } = await supabase
    .from('loan_collateral_items')
    .select(
      `id, description, category, metal_type, karat, weight_grams, jewelry_size, est_value, photo_path, extra_photo_paths, position,
       coating, stones, gemstone_notes,
       jewelry_brand, jewelry_model, jewelry_serial,
       electronic_brand, electronic_model, electronic_serial,
       tool_brand, tool_model, tool_serial,
       general_brand, general_model, general_serial,
       firearm_make, firearm_model, firearm_serial_number,
       pawn_category_slug, firearm_type, firearm_caliber, firearm_importer`,
    )
    .eq('loan_id', loan.id)
    .is('deleted_at', null)
    .order('position', { ascending: true })

  const createdInventoryIds: string[] = []
  for (const item of collateral ?? []) {
    // What the ticket knew about the piece beyond its description: brand,
    // model, serial, coating, stones (lib/pawn/forfeit-inventory).
    const details = inventoryDetailsFromCollateral(item)
    const { data: inv, error: invErr } = await supabase
      .from('inventory_items')
      .insert({
        tenant_id: tenantId,
        sku: '',
        sku_number: 0,
        description: item.description,
        category: item.category,
        metal: item.metal_type ?? null,
        // As inventory keeps it: "14K", "925".
        karat: purityForInventory(item.metal_type, item.karat),
        weight_grams: item.weight_grams,
        jewelry_size: item.jewelry_size,
        coating: details.coating,
        brand: details.brand,
        model: details.model,
        serial_number: details.serial_number,
        cost_basis: item.est_value ?? 0,
        list_price: null,
        source: 'pawn_forfeit',
        source_loan_id: loan.id,
        // A forfeited firearm keeps its gun-log line (patches/0153): the
        // database links the line to this row by the collateral item.
        source_collateral_item_id: item.id,
        ...firearmInventoryFields(item),
        acquired_at: todayInTimezone(rules.timezone),
        acquired_cost: item.est_value ?? 0,
        location: 'safe',
        status: 'available',
        notes: details.stoneNotes
          ? `Forfeited from ticket ${loan.id}. Stones: ${details.stoneNotes}`
          : `Forfeited from ticket ${loan.id}`,
        created_by: userId,
        updated_by: userId,
      })
      .select('id')
      .single()

    if (invErr || !inv) {
      console.error(
        '[pawn.forfeit] inventory insert failed for collateral',
        item.id,
        invErr?.message,
      )
      continue
    }

    createdInventoryIds.push(inv.id)

    // The stones written at the counter, one inventory stone per line.
    if (details.stones.length > 0) {
      const { error: stoneErr } = await supabase.from('inventory_item_stones').insert(
        details.stones.map((st) => ({
          tenant_id: tenantId,
          item_id: inv.id,
          position: st.position,
          count: st.count,
          stone_type: st.stone_type,
          carat: st.carat,
          is_total_carat: true,
          color: st.color,
          cut: st.cut,
          clarity: st.clarity,
        })),
      )
      if (stoneErr) {
        console.error('[pawn.forfeit] stones insert failed for collateral', item.id, stoneErr.message)
      }
    }

    // Re-link EVERY photo (main first, patches/0114) by inserting fresh
    // inventory_item_photos rows that point at the same Storage paths. The
    // files are unchanged; ownership of a path now spans both
    // loan_collateral_items and inventory_item_photos, which is fine since
    // loans never hard-delete.
    const photos = allPhotoPaths(item)
    if (photos.length > 0) {
      await supabase.from('inventory_item_photos').insert(
        photos.map((path, position) => ({
          tenant_id: tenantId,
          item_id: inv.id,
          storage_path: path,
          is_primary: position === 0,
          position,
          created_by: userId,
        })),
      )
    }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'loans',
    recordId: loan.id,
    changes: {
      kind: 'forfeit',
      created_inventory_ids: createdInventoryIds,
      collateral_count: (collateral ?? []).length,
      notes: v.notes ?? null,
    },
  })

  revalidatePath(`/pawn/${loan.id}`)
  revalidatePath('/pawn')
  revalidatePath('/inventory')
  return { ok: true }
}

// ── Void ────────────────────────────────────────────────────────────────────

export async function voidLoanAction(formData: FormData): Promise<ActionResult> {
  // Settings > General / 'settings.void_without_reason' (patches/0208).
  await fillVoidReason(formData)
  const parsed = loanVoidSchema.safeParse({
    loan_id: formData.get('loan_id'),
    reason: formData.get('reason'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { loan, supabase, userId, tenantId } = await resolveLoanScope(v.loan_id, 'pawn.void_ticket')
  if (isTerminalStatus(loan.status as LoanStatus)) {
    return { error: 'terminal_status' }
  }

  const { error: upErr } = await supabase
    .from('loans')
    .update({ status: 'voided' as LoanStatus, updated_by: userId })
    .eq('id', loan.id)
    .eq('tenant_id', tenantId)
  if (upErr) return { error: upErr.message }

  await supabase.from('loan_events').insert({
    loan_id: loan.id,
    tenant_id: tenantId,
    event_type: 'void',
    amount: null,
    principal_paid: 0,
    interest_paid: 0,
    fees_paid: 0,
    payment_method: null,
    notes: v.reason,
    performed_by: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'loans',
    recordId: loan.id,
    changes: { kind: 'void', reason: v.reason },
  })

  revalidatePath(`/pawn/${loan.id}`)
  revalidatePath('/pawn')
  return { ok: true }
}

// ── Print ticket (lock core fields) ────────────────────────────────────────

export async function printTicketAction(loanId: string): Promise<ActionResult> {
  if (!loanId) return { error: 'missing_loan_id' }
  const { loan, supabase, userId, tenantId } = await resolveLoanScope(loanId)

  if (loan.is_printed) {
    // Printed again after a same-day principal change (patches/0278): the
    // new ticket is the one the customer signs — stamp when it was printed.
    const { data: lastChange } = await createAdminClient()
      .from('loan_principal_changes')
      .select('created_at')
      .eq('tenant_id', tenantId)
      .eq('loan_id', loan.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    const { data: printed } = await supabase.from('loans').select('printed_at').eq('id', loan.id).maybeSingle()
    if (lastChange && (!printed?.printed_at || Date.parse(printed.printed_at) < Date.parse(lastChange.created_at))) {
      const { error } = await supabase
        .from('loans')
        .update({ printed_at: new Date().toISOString(), updated_by: userId })
        .eq('id', loan.id)
        .eq('tenant_id', tenantId)
      if (error) return { error: error.message }
      await logAudit({ tenantId, userId, action: 'update', tableName: 'loans', recordId: loan.id, changes: { kind: 'reprint_after_principal_change' } })
      revalidatePath(`/pawn/${loan.id}`)
    }
    return { ok: true }
  }

  const { error } = await supabase
    .from('loans')
    .update({
      is_printed: true,
      printed_at: new Date().toISOString(),
      updated_by: userId,
    })
    .eq('id', loan.id)
    .eq('tenant_id', tenantId)
  if (error) return { error: error.message }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'loans',
    recordId: loan.id,
    changes: { kind: 'print', is_printed: true },
  })

  revalidatePath(`/pawn/${loan.id}`)
  return { ok: true }
}

// Suppress lint on unused import — toMoney is exposed from this module to
// keep the surface consistent for future actions (e.g., partial split helper).
void toMoney
