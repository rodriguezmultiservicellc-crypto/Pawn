import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import { chargeModelOf, todayInTimezone } from '@/lib/jurisdictions/rules'
import { commitPayment, PAYMENT_LOAN_COLUMNS, payLoansTogether, planPayment, type ScopedLoan } from '@/lib/pawn/payment-commit'
import { layawayAddPayments, layawayAddTenders, posErrorKey } from './money'
import { afterLayawayGroupPayment, afterLayawayPayment } from './layaway-payment-after'
import { loadShopReader, readerActionView } from './reader-server'
import { cardIdGate, recordCardIdCheck } from './card-id-server'
import type { CardIdKind } from './card-id'
import { mapStripeBrand, readerChargeState } from './reader'
import {
  chargeMatchesPayment,
  layawayGroupReaderRequestSchema,
  loanGroupReaderRequestSchema,
  layawayReaderRequestSchema,
  loanReaderRequestSchema,
  pollFromRow,
  type ReaderChargeKind,
  type ReaderChargeStatus,
  type TicketReaderPoll,
} from './reader-charge'
import {
  cancelPaymentIntent,
  cancelReaderAction,
  createCardPresentPaymentIntent,
  getTerminalReader,
  processPaymentIntentOnReader,
  retrievePaymentIntent,
  simulateReaderTap,
  tenantStripeReady,
  tenantStripeTestMode,
  type CardPresentIntentStatus,
  type StripeReader,
} from '@/lib/stripe/terminal'

/**
 * Server side of a pawn / layaway payment on the card reader (patches/0184,
 * lib/pos/reader-charge.ts). Callers guard the role FIRST; everything here
 * uses the service-role client.
 */

const SYSTEM_USER = '00000000-0000-0000-0000-000000000000'

export type ReaderChargeRow = {
  id: string
  tenant_id: string
  kind: ReaderChargeKind
  loan_id: string | null
  layaway_id: string | null
  customer_id: string | null
  amount: number | string
  request: unknown
  stripe_payment_intent_id: string
  reader_id: string | null
  status: ReaderChargeStatus
  booked_loan_event_id: string | null
  booked_layaway_payment_id: string | null
  booked_payment_group_id: string | null
  error: string | null
  card_last4: string | null
  created_by: string
}

const ROW_COLUMNS =
  'id, tenant_id, kind, loan_id, layaway_id, customer_id, amount, request, stripe_payment_intent_id, reader_id, status, booked_loan_event_id, booked_layaway_payment_id, booked_payment_group_id, error, card_last4, created_by'

/** A charge of THIS shop (the caller's active, already-guarded tenant). */
export async function loadReaderCharge(tenantId: string, chargeId: string): Promise<ReaderChargeRow | null> {
  const { data } = await createAdminClient()
    .from('reader_charges')
    .select(ROW_COLUMNS)
    .eq('id', chargeId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  return (data as ReaderChargeRow | null) ?? null
}

// ── Start ───────────────────────────────────────────────────────────────────

export type StartTicketReaderResult = { ok: true; chargeId: string } | { ok: false; error: string }

/**
 * Charge a payment the caller has ALREADY priced and checked (planPayment /
 * the layaway balance) on the shop's reader. Writes the pending request; books
 * nothing.
 */
export async function startTicketReaderCharge(args: {
  tenantId: string
  userId: string
  kind: ReaderChargeKind
  loanId?: string
  layawayId?: string
  /** Pay together: the customer whose layaways these are. */
  customerId?: string
  amount: number
  request: Record<string, unknown>
  description: string
  /** ID for card payments (patches/0284): REQUIRED, so no reader path skips
   *  it — the transaction kind and the customer whose ID is checked. */
  cardId: { kind: CardIdKind; customerId: string | null }
}): Promise<StartTicketReaderResult> {
  const reader = await loadShopReader(args.tenantId)
  if (!reader) return { ok: false, error: 'readerNotPaired' }
  if (!(await tenantStripeReady(args.tenantId))) return { ok: false, error: 'tenantStripeNotConnected' }

  // Before the card is charged: the customer's ID on file, or an override.
  const idGate = await cardIdGate({
    tenantId: args.tenantId,
    userId: args.userId,
    kind: args.cardId.kind,
    customerId: args.cardId.customerId,
    cardAmount: args.amount,
  })
  if (!idGate.ok) return { ok: false, error: idGate.error }

  let piId: string
  try {
    const pi = await createCardPresentPaymentIntent({
      tenantId: args.tenantId,
      amount: args.amount,
      description: args.description,
      metadata: {
        kind: args.kind,
        ...(args.loanId ? { loan_id: args.loanId } : {}),
        ...(args.layawayId ? { layaway_id: args.layawayId } : {}),
        ...(args.customerId ? { customer_id: args.customerId } : {}),
      },
    })
    piId = pi.id
  } catch (e) {
    console.error('[reader-charge] create PaymentIntent failed', e)
    return { ok: false, error: 'readerFailed' }
  }

  const { data: row, error } = await createAdminClient()
    .from('reader_charges')
    .insert({
      tenant_id: args.tenantId,
      kind: args.kind,
      loan_id: args.loanId ?? null,
      layaway_id: args.layawayId ?? null,
      customer_id: args.customerId ?? null,
      amount: args.amount,
      request: args.request as never,
      stripe_payment_intent_id: piId,
      reader_id: reader.readerId,
      created_by: args.userId,
    })
    .select('id')
    .single()
  if (error || !row) {
    console.error('[reader-charge] insert failed', error?.message)
    await cancelPaymentIntent({ tenantId: args.tenantId, paymentIntentId: piId }).catch(() => undefined)
    return { ok: false, error: 'generic' }
  }

  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'reader_charge_start',
    tableName: 'reader_charges',
    recordId: row.id,
    changes: { kind: args.kind, loan_id: args.loanId ?? null, layaway_id: args.layawayId ?? null, customer_id: args.customerId ?? null, amount: args.amount, payment_intent: piId },
  })
  await recordCardIdCheck({
    tenantId: args.tenantId,
    userId: args.userId,
    pass: idGate.pass,
    recordId: args.loanId ?? args.layawayId ?? null,
    paymentRef: `reader_charge:${row.id}`,
  })

  try {
    // A ticket payment never asks for a tip.
    await processPaymentIntentOnReader({ tenantId: args.tenantId, readerId: reader.readerId, paymentIntentId: piId, askForTip: false })
  } catch (e) {
    // Reader offline / busy: the charge stays pending — the dialog offers
    // Try again (same intent) or Cancel.
    console.error('[reader-charge] process_payment_intent failed', e)
  }
  return { ok: true, chargeId: row.id }
}

// ── Status / book ───────────────────────────────────────────────────────────

/** Read the charge from Stripe; book the payment once the card is approved. */
export async function pollTicketReaderCharge(row: ReaderChargeRow): Promise<TicketReaderPoll> {
  const done = pollFromRow(row)
  if (done) return done

  const pi = await retrievePaymentIntent({ tenantId: row.tenant_id, paymentIntentId: row.stripe_payment_intent_id })
  let reader: StripeReader | null = null
  if (row.reader_id && pi.status !== 'succeeded' && pi.status !== 'requires_capture') {
    reader = await getTerminalReader({ tenantId: row.tenant_id, readerId: row.reader_id }).catch(() => null)
  }
  const st = readerChargeState(pi, readerActionView(reader), row.stripe_payment_intent_id)
  if (st.state !== 'approved') return st
  return bookReaderCharge(row, pi, 'counter')
}

type IntentForBooking = {
  id: string
  amount?: number | null
  amount_details?: CardPresentIntentStatus['amount_details']
  latest_charge?: CardPresentIntentStatus['latest_charge']
}

/**
 * Book an APPROVED reader charge, once. Claims the row (pending → booking);
 * a caller that loses the claim gets the row's state. Never throws: what
 * could not be written is left 'not_booked' with the reason, for staff.
 */
export async function bookReaderCharge(
  row: ReaderChargeRow,
  pi: IntentForBooking,
  via: 'counter' | 'webhook',
): Promise<TicketReaderPoll> {
  const admin = createAdminClient()
  const { data: claimed } = await admin
    .from('reader_charges')
    .update({ status: 'booking' })
    .eq('id', row.id)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()
  if (!claimed) {
    const now = await loadReaderCharge(row.tenant_id, row.id)
    return (now && pollFromRow(now)) ?? { state: 'waiting' }
  }

  const ch = pi.latest_charge && typeof pi.latest_charge !== 'string' ? pi.latest_charge : null
  const card = ch?.payment_method_details?.card_present ?? null
  const cardBrand = mapStripeBrand(card?.brand)
  const cardLast4 = card?.last4 && /^\d{4}$/.test(card.last4) ? card.last4 : null

  let outcome: BookOutcome
  if (!chargeMatchesPayment(row.amount, pi)) {
    outcome = { ok: false, error: 'readerAmountMismatch' }
  } else {
    try {
      outcome =
        row.kind === 'loan_payment'
          ? await bookLoanPayment(row)
          : row.kind === 'loan_group_payment'
            ? await bookLoanGroupPayment(row)
            : row.kind === 'layaway_group_payment'
              ? await bookLayawayGroupPayment(row)
              : await bookLayawayPayment(row)
    } catch (e) {
      console.error('[reader-charge] booking threw', row.id, e)
      outcome = { ok: false, error: 'generic' }
    }
  }

  if (!outcome.ok) {
    await admin
      .from('reader_charges')
      .update({ status: 'not_booked', error: outcome.error.slice(0, 500), card_brand: cardBrand, card_last4: cardLast4, booked_via: via })
      .eq('id', row.id)
    console.error(`[reader-charge] ${row.id}: card charged ${row.amount} but NOT booked (${outcome.error}) — record it or refund it`)
    await logAudit({
      tenantId: row.tenant_id,
      userId: via === 'counter' ? row.created_by : SYSTEM_USER,
      action: 'stripe_payment_needs_refund',
      tableName: row.kind === 'loan_payment' ? 'loans' : row.kind === 'layaway_payment' ? 'layaways' : 'reader_charges',
      recordId: row.loan_id ?? row.layaway_id ?? row.id,
      changes: { reason: outcome.error, amount: Number(row.amount), payment_intent_id: row.stripe_payment_intent_id, reader_charge_id: row.id, via },
    })
    return { state: 'approved', booked: false, loanEventId: null, groupId: null, error: outcome.error, cardLast4 }
  }

  const { error: markErr } = await admin
    .from('reader_charges')
    .update({
      status: 'booked',
      booked_loan_event_id: outcome.loanEventId,
      booked_layaway_payment_id: outcome.layawayPaymentId,
      booked_payment_group_id: outcome.groupId,
      booked_via: via,
      card_brand: cardBrand,
      card_last4: cardLast4,
      error: outcome.warning,
    })
    .eq('id', row.id)
  if (markErr) console.error('[reader-charge] booked but not marked', row.id, markErr.message)
  await logAudit({
    tenantId: row.tenant_id,
    userId: via === 'counter' ? row.created_by : SYSTEM_USER,
    action: 'card_present_succeeded',
    tableName: 'reader_charges',
    recordId: row.id,
    changes: {
      kind: row.kind,
      via,
      amount: Number(row.amount),
      payment_intent: row.stripe_payment_intent_id,
      loan_event_id: outcome.loanEventId,
      layaway_payment_id: outcome.layawayPaymentId,
      payment_group_id: outcome.groupId,
      card_last4: cardLast4,
      ...(outcome.warning ? { warning: outcome.warning } : {}),
    },
  })
  return { state: 'approved', booked: true, loanEventId: outcome.loanEventId, groupId: outcome.groupId, error: outcome.warning, cardLast4 }
}

type BookOutcome =
  | { ok: true; loanEventId: string | null; layawayPaymentId: string | null; groupId: string | null; warning: string | null }
  | { ok: false; error: string }

/** Pawn: priced AGAIN now, then written — planPayment → commitPayment (rule 25). */
async function bookLoanPayment(row: ReaderChargeRow) {
  const admin = createAdminClient()
  const req = loanReaderRequestSchema.safeParse(row.request)
  if (!req.success || !row.loan_id) return { ok: false as const, error: 'generic' }
  const { data: loan } = await admin
    .from('loans')
    .select(PAYMENT_LOAN_COLUMNS)
    .eq('id', row.loan_id)
    .eq('tenant_id', row.tenant_id)
    .is('deleted_at', null)
    .maybeSingle()
  if (!loan) return { ok: false as const, error: 'generic' }
  const rules = await loadTenantRules(admin, row.tenant_id)
  const today = todayInTimezone(rules.timezone)
  const charge = chargeModelOf(rules)
  const input = {
    amount: Number(row.amount),
    payment_method: 'card' as const,
    fees_paid: 0,
    periods: req.data.periods,
    new_due_date: req.data.new_due_date ?? undefined,
    notes: req.data.notes,
    principal_first: req.data.principal_first,
  }
  const scoped = loan as unknown as ScopedLoan
  const planned = await planPayment({ supabase: admin, loan: scoped, today, charge, input })
  if ('error' in planned) return { ok: false as const, error: planned.error }
  const res = await commitPayment({
    supabase: admin,
    userId: row.created_by,
    tenantId: row.tenant_id,
    loan: scoped,
    today,
    charge,
    input,
    plan: planned.plan,
    groupId: null,
  })
  if (!res.eventId) return { ok: false as const, error: res.error ?? 'generic' }
  // The money is on the ticket; a status / due-date step that failed is a warning.
  return { ok: true as const, loanEventId: res.eventId, layawayPaymentId: null, groupId: null, warning: res.error ?? null }
}

/**
 * Layaway: layaway_add_payment, as a card already approved (rule 46) — through
 * layaway_add_tenders (patches/0196) so its sale_payments row says
 * card_entry 'reader' and the register close counts it as Card.
 */
async function bookLayawayPayment(row: ReaderChargeRow) {
  const admin = createAdminClient()
  const req = layawayReaderRequestSchema.safeParse(row.request)
  if (!req.success || !row.layaway_id) return { ok: false as const, error: 'generic' }
  const { data: lay } = await admin
    .from('layaways')
    .select('id, sale_id, total_due')
    .eq('id', row.layaway_id)
    .eq('tenant_id', row.tenant_id)
    .maybeSingle()
  if (!lay) return { ok: false as const, error: 'generic' }
  const amount = Number(row.amount)
  if (!row.stripe_payment_intent_id) return { ok: false as const, error: 'generic' }
  const booked = await layawayAddTenders({
    tenantId: row.tenant_id,
    userId: row.created_by,
    layawayId: lay.id,
    lines: [{ method: 'card', amount, type_id: null, reference: null, card_entry: 'reader', stripe_pi: row.stripe_payment_intent_id }],
    notes: req.data.notes,
  })
  if (!booked.ok) return { ok: false as const, error: posErrorKey(booked.error) }
  const one = booked.data.payments[0]
  const paid = { data: { paymentId: one.paymentId, paidTotal: one.paidTotal, balance: one.balance, completed: one.completed } }
  await afterLayawayPayment({
    tenantId: row.tenant_id,
    userId: row.created_by,
    layaway: lay,
    amount,
    method: 'card',
    paidTotal: paid.data.paidTotal,
    balance: paid.data.balance,
    completed: paid.data.completed,
    extra: { card_entry: 'reader', payment_intent: row.stripe_payment_intent_id },
  })
  return { ok: true as const, loanEventId: null, layawayPaymentId: paid.data.paymentId, groupId: null, warning: null }
}

/**
 * Pawn Pay together: every ticket priced AGAIN now, then written as one group
 * — payLoansTogether (rule 25, patches/0186). One refusal writes nothing.
 */
async function bookLoanGroupPayment(row: ReaderChargeRow): Promise<BookOutcome> {
  const admin = createAdminClient()
  const req = loanGroupReaderRequestSchema.safeParse(row.request)
  if (!req.success || !row.customer_id) return { ok: false, error: 'generic' }
  const ids = req.data.lines.map((l) => l.loan_id)
  const { data: rows, error } = await admin
    .from('loans')
    .select(PAYMENT_LOAN_COLUMNS)
    .eq('tenant_id', row.tenant_id)
    .is('deleted_at', null)
    .in('id', ids)
  if (error) return { ok: false, error: 'generic' }
  const loans = ids.map((id) => (rows as unknown as ScopedLoan[] | null)?.find((l) => l.id === id))
  if (loans.some((l) => !l || l.customer_id !== row.customer_id)) return { ok: false, error: 'mixed_customers' }
  const rules = await loadTenantRules(admin, row.tenant_id)
  const out = await payLoansTogether({
    supabase: admin,
    userId: row.created_by,
    tenantId: row.tenant_id,
    loans: loans as ScopedLoan[],
    requests: req.data.lines.map((l) => ({
      amount: l.amount,
      payment_method: 'card' as const,
      fees_paid: 0,
      periods: l.periods,
      new_due_date: l.new_due_date ?? undefined,
      notes: req.data.notes,
    })),
    today: todayInTimezone(rules.timezone),
    charge: chargeModelOf(rules),
  })
  if ('refused' in out) return { ok: false, error: out.refused.error }
  // Some tickets were paid before it stopped: the money IS on them.
  if ('error' in out) {
    return out.groupId
      ? { ok: true, loanEventId: null, layawayPaymentId: null, groupId: out.groupId, warning: 'partly_saved' }
      : { ok: false, error: 'partly_saved' }
  }
  return { ok: true, loanEventId: null, layawayPaymentId: null, groupId: out.groupId, warning: null }
}

/** Pay together: layaway_add_payments with the one approved card (rule 46, patches/0185). */
async function bookLayawayGroupPayment(row: ReaderChargeRow): Promise<BookOutcome> {
  const req = layawayGroupReaderRequestSchema.safeParse(row.request)
  if (!req.success || !row.customer_id) return { ok: false, error: 'generic' }
  const paid = await layawayAddPayments({
    tenantId: row.tenant_id,
    userId: row.created_by,
    customerId: row.customer_id,
    method: 'card',
    cardStatus: 'succeeded',
    paymentIntentId: row.stripe_payment_intent_id,
    lines: req.data.lines.map((l) => ({ layawayId: l.layaway_id, amount: l.amount })),
    notes: req.data.notes,
  })
  if (!paid.ok) return { ok: false, error: posErrorKey(paid.error) }
  await afterLayawayGroupPayment({
    tenantId: row.tenant_id,
    userId: row.created_by,
    customerId: row.customer_id,
    method: 'card',
    groupId: paid.data.groupId,
    payments: paid.data.payments,
    extra: { card_entry: 'reader', payment_intent: row.stripe_payment_intent_id },
  })
  return { ok: true, loanEventId: null, layawayPaymentId: null, groupId: paid.data.groupId, warning: null }
}

// ── Retry / cancel / simulate ───────────────────────────────────────────────

export async function retryTicketReaderCharge(row: ReaderChargeRow): Promise<{ ok: boolean; error?: string }> {
  if (row.status !== 'pending' || !row.reader_id) return { ok: false, error: 'generic' }
  try {
    await processPaymentIntentOnReader({
      tenantId: row.tenant_id,
      readerId: row.reader_id,
      paymentIntentId: row.stripe_payment_intent_id,
      askForTip: false,
    })
    return { ok: true }
  } catch (e) {
    console.error('[reader-charge] retry failed', e)
    return { ok: false, error: 'readerFailed' }
  }
}

/**
 * Stop the reader and cancel the intent. If Stripe says the card was approved
 * after all, the payment is booked instead and that result returned.
 */
export async function cancelTicketReaderCharge(row: ReaderChargeRow, userId: string): Promise<TicketReaderPoll> {
  const done = pollFromRow(row)
  if (done) return done
  if (row.reader_id) {
    await cancelReaderAction({ tenantId: row.tenant_id, readerId: row.reader_id }).catch(() => undefined)
  }
  try {
    await cancelPaymentIntent({ tenantId: row.tenant_id, paymentIntentId: row.stripe_payment_intent_id })
  } catch (e) {
    const st = await pollTicketReaderCharge(row).catch(() => null)
    if (st?.state === 'approved') return st
    console.error('[reader-charge] cancel intent failed', e)
  }
  const { data: marked } = await createAdminClient()
    .from('reader_charges')
    .update({ status: 'canceled' })
    .eq('id', row.id)
    .eq('status', 'pending')
    .select('id')
    .maybeSingle()
  if (marked) {
    await logAudit({
      tenantId: row.tenant_id,
      userId,
      action: 'card_present_failed',
      tableName: 'reader_charges',
      recordId: row.id,
      changes: { reason: 'cancelled_at_counter', payment_intent: row.stripe_payment_intent_id },
    })
  }
  return { state: 'canceled' }
}

/** TEST MODE ONLY — a simulated reader taps a test card. */
export async function simulateTicketReaderTap(row: ReaderChargeRow): Promise<{ ok: boolean }> {
  if (!row.reader_id || !(await tenantStripeTestMode(row.tenant_id))) return { ok: false }
  try {
    await simulateReaderTap({ tenantId: row.tenant_id, readerId: row.reader_id })
    return { ok: true }
  } catch {
    return { ok: false }
  }
}

// ── Webhook ─────────────────────────────────────────────────────────────────

/**
 * payment_intent.succeeded for a pawn / layaway reader charge. Returns false
 * when the intent is not one. The event's shop must be the charge's shop.
 */
export async function handleReaderChargeSucceeded(
  pi: IntentForBooking,
  origin: { account: string | undefined; tenantId: string | null },
): Promise<boolean> {
  const { data } = await createAdminClient()
    .from('reader_charges')
    .select(ROW_COLUMNS)
    .eq('stripe_payment_intent_id', pi.id)
    .maybeSingle()
  const row = data as ReaderChargeRow | null
  if (!row) return false
  if (!origin.account || !origin.tenantId || origin.tenantId !== row.tenant_id) {
    console.warn(`[stripe-webhook] refused reader charge ${row.id}: account does not belong to its tenant`, {
      account: origin.account ?? null,
    })
    return true
  }
  if (row.status === 'pending') await bookReaderCharge(row, pi, 'webhook')
  return true
}
