'use server'

import { fillVoidReason, voidReasonOptionalAt } from '@/lib/voids/reason-server'
import { voidReasonOrDefault } from '@/lib/voids/reason'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import {
  layawayAddPaymentSchema,
  layawayCancelSchema,
} from '@/lib/validations/pos'
import { envelopeNumberSchema } from '@/lib/validations/envelope'
import { logAudit } from '@/lib/audit'
import { r2, toMoney } from '@/lib/pos/cart'
import { afterSaleCompleted, layawayAddPayment, layawayAddTenders, posErrorKey } from '@/lib/pos/money'
import { planCardRefund, totalRefundable } from '@/lib/pos/card-refund'
import { loadRefundableCharges, runCardRefunds } from '@/lib/pos/card-refund-server'
import { planTenders } from '@/lib/pos/tenders'
import { afterLayawayPayment } from '@/lib/pos/layaway-payment-after'
import { defaultCancelFee } from '@/lib/pos/layaway-move'
import { startTicketReaderCharge, type StartTicketReaderResult } from '@/lib/pos/reader-charges-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { refundCardPayment } from '@/lib/stripe/terminal'
import { cardIdGate, recordCardIdCheck } from '@/lib/pos/card-id-server'
import { cardPartOf } from '@/lib/pos/card-id'
import type {
  PaymentMethod,
} from '@/types/database-aliases'

export type LayawayActionResult = {
  error?: string
  ok?: boolean
  /** Split with the reader (patches/0196): what the reader still has to charge. */
  remaining?: number
  /** Cash handed back. */
  change?: number
}

async function resolveLayawayScope(layawayId: string) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: lay } = await ctx.supabase
    .from('layaways')
    .select(
      'id, tenant_id, sale_id, customer_id, status, total_due, paid_total, balance_remaining, cancellation_fee_pct',
    )
    .eq('id', layawayId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!lay) redirect('/pos/layaways')
  return { lay, ctx }
}

// ── Add layaway payment ────────────────────────────────────────────────────

export async function addLayawayPaymentAction(
  formData: FormData,
): Promise<LayawayActionResult> {
  const parsed = layawayAddPaymentSchema.safeParse({
    layaway_id: formData.get('layaway_id'),
    amount: formData.get('amount'),
    payment_method: formData.get('payment_method') ?? 'cash',
    reader_id: formData.get('reader_id'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { lay } = await resolveLayawayScope(v.layaway_id)
  if (lay.status !== 'active') return { error: 'wrong_status' }

  const { userId } = await requirePermission(lay.tenant_id, 'pos.sell')

  // The tenders (patches/0196): one, or several — cash, the card machine
  // with its slip, a check, the shop's payment types (Zelle…). All in one
  // transaction through layaway_add_payment, so the card machine's slip is
  // kept and the register close counts it. With `rest_on_reader` the
  // tenders may leave part of the amount for the card reader, charged next.
  const tendersRaw = formData.get('tenders')
  if (typeof tendersRaw === 'string' && tendersRaw.trim() !== '') {
    const restOnReader = formData.get('rest_on_reader') === '1'
    const planned = planTenders(tendersRaw, v.amount)
    if (!planned.ok) return { error: planned.error }
    if (planned.plan.remaining > 0 && !restOnReader) return { error: 'balanceRemaining' }
    // ID for card payments (patches/0284): the card part + the reader's share,
    // before anything is booked (the reader checks its share again).
    const machineCard = cardPartOf(planned.plan.lines)
    const idGate = await cardIdGate({ tenantId: lay.tenant_id, userId, kind: 'layaway', customerId: lay.customer_id, cardAmount: machineCard + planned.plan.remaining })
    if (!idGate.ok) return { error: idGate.error }
    const booked = await layawayAddTenders({
      tenantId: lay.tenant_id,
      userId,
      layawayId: lay.id,
      lines: planned.plan.lines,
      notes: v.notes ?? null,
    })
    if (!booked.ok) return { error: posErrorKey(booked.error) }
    if (machineCard > 0) {
      await recordCardIdCheck({ tenantId: lay.tenant_id, userId, pass: idGate.pass, recordId: lay.id, paymentRef: `layaway_payment_group:${booked.data.groupId}` })
    }
    const last = booked.data.payments.at(-1)
    await afterLayawayPayment({
      tenantId: lay.tenant_id,
      userId,
      layaway: lay,
      amount: planned.plan.paid,
      method: planned.plan.lines.length > 1 ? 'split' : planned.plan.lines[0].method,
      paidTotal: last?.paidTotal ?? 0,
      balance: last?.balance ?? 0,
      completed: booked.data.payments.some((p) => p.completed),
      extra: {
        tenders: planned.plan.lines.map((l) => ({ method: l.method, amount: l.amount, type_id: l.type_id, reference: l.reference })),
        payment_group_id: booked.data.groupId,
        ...(planned.plan.remaining > 0 ? { rest_on_reader: planned.plan.remaining } : {}),
      },
    })
    revalidatePath(`/pos/layaways/${lay.id}`)
    revalidatePath('/pos/layaways')
    revalidatePath('/sessions')
    return { ok: true, remaining: planned.plan.remaining, change: planned.plan.change }
  }

  // One database transaction (patches/0076): the layaway payment, its
  // mirror on the sale, both paid totals — and, when this clears the
  // balance, sale completion (stock to sold, consignor accrual). A card at
  // the layaway counter is run on the shop's own terminal: there is no
  // PaymentIntent to settle later, so it is recorded as money in hand.
  // ID for card payments (patches/0284) first.
  const idGate =
    v.payment_method === 'card'
      ? await cardIdGate({ tenantId: lay.tenant_id, userId, kind: 'layaway', customerId: lay.customer_id, cardAmount: v.amount })
      : ({ ok: true, pass: null } as const)
  if (!idGate.ok) return { error: idGate.error }
  const paid = await layawayAddPayment({
    tenantId: lay.tenant_id,
    userId,
    layawayId: lay.id,
    amount: v.amount,
    method: v.payment_method as PaymentMethod,
    cardStatus: 'not_used',
    notes: v.notes ?? null,
  })
  if (!paid.ok) return { error: posErrorKey(paid.error) }
  await recordCardIdCheck({ tenantId: lay.tenant_id, userId, pass: idGate.pass, recordId: lay.id, paymentRef: `layaway:${lay.id}:card_machine` })
  await afterLayawayPayment({
    tenantId: lay.tenant_id,
    userId,
    layaway: lay,
    amount: v.amount,
    method: v.payment_method,
    paidTotal: paid.data.paidTotal,
    balance: paid.data.balance,
    completed: paid.data.completed,
  })

  revalidatePath(`/pos/layaways/${lay.id}`)
  revalidatePath('/pos/layaways')
  revalidatePath('/sessions')
  return { ok: true }
}

/**
 * The same payment, charged on the shop's card reader (patches/0184).
 * Checked here first (active, not over the balance); nothing is booked until
 * the card is approved — then reader-charges-server books it through
 * layaway_add_payment, like the counter.
 */
export async function startLayawayPaymentOnReaderAction(formData: FormData): Promise<StartTicketReaderResult> {
  const parsed = layawayAddPaymentSchema.safeParse({
    layaway_id: formData.get('layaway_id'),
    amount: formData.get('amount'),
    payment_method: 'card',
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { ok: false, error: 'validationFailed' }
  const v = parsed.data

  const { lay, ctx } = await resolveLayawayScope(v.layaway_id)
  if (lay.status !== 'active') return { ok: false, error: 'wrongStatus' }
  const { userId } = await requirePermission(lay.tenant_id, 'pos.sell')
  if (r2(v.amount) > r2(Number(lay.balance_remaining))) return { ok: false, error: 'paymentExceedsBalance' }

  const { data: sale } = await ctx.supabase.from('sales').select('sale_number').eq('id', lay.sale_id).maybeSingle()
  return startTicketReaderCharge({
    tenantId: lay.tenant_id,
    userId,
    kind: 'layaway_payment',
    layawayId: lay.id,
    amount: v.amount,
    request: { notes: v.notes ?? null },
    description: `Layaway ${sale?.sale_number ?? lay.id} payment`,
    cardId: { kind: 'layaway', customerId: lay.customer_id },
  })
}

// ── Envelope / tracking number ─────────────────────────────────────────────

/**
 * Set or change the layaway's envelope number (patches/0181). The shop's own
 * label — not money — so any status may carry one. Audited.
 */
export async function setLayawayTrackingAction(input: {
  layaway_id: string
  tracking_number: string
}): Promise<{ ok: true; tracking_number: string } | { ok: false; error: 'validation_failed' | 'generic' }> {
  const id = String(input.layaway_id ?? '')
  const parsed = envelopeNumberSchema.safeParse(input.tracking_number ?? '')
  // Clearing is refused: a layaway opens with an envelope number (patches/0188)
  // and keeps one.
  if (!/^[0-9a-f-]{36}$/i.test(id) || !parsed.success || parsed.data == null) {
    return { ok: false, error: 'validation_failed' }
  }
  const next = parsed.data

  const { lay, ctx } = await resolveLayawayScope(id)
  const { userId } = await requirePermission(lay.tenant_id, 'pos.sell')

  const { data: before } = await ctx.supabase
    .from('layaways')
    .select('tracking_number')
    .eq('id', lay.id)
    .eq('tenant_id', lay.tenant_id)
    .maybeSingle()
  const { data: saved, error } = await ctx.supabase
    .from('layaways')
    .update({ tracking_number: next, updated_by: userId })
    .eq('id', lay.id)
    .eq('tenant_id', lay.tenant_id)
    .select('id')
  if (error || !saved?.length) {
    console.error('[layaway.tracking]', error?.message ?? 'no row changed')
    return { ok: false, error: 'generic' }
  }

  await logAudit({
    tenantId: lay.tenant_id,
    userId,
    action: 'update',
    tableName: 'layaways',
    recordId: lay.id,
    changes: { tracking_number: { from: before?.tracking_number ?? null, to: next } },
  })

  revalidatePath(`/pos/layaways/${lay.id}`)
  revalidatePath('/pos/layaways')
  return { ok: true, tracking_number: next }
}

// ── Void a payment ─────────────────────────────────────────────────────────

const VOID_ERRORS = [
  'void_reason_required',
  'payment_not_found',
  'payment_not_voidable',
  'payment_imported',
  'payment_online_refund_in_stripe',
  'payment_reader_needs_refund',
  'payment_already_voided',
  'layaway_not_active',
  // A paid-off layaway reopens on a void (patches/0205), except:
  'layaway_reopen_consignment',
  'layaway_reopen_firearm',
  'layaway_reopen_loyalty',
] as const
export type LayawayVoidError =
  | (typeof VOID_ERRORS)[number]
  | 'validation_failed'
  | 'generic'
  /** Stripe refused the refund of a card-reader payment: nothing was voided. */
  | 'card_refund_failed'
  /** The card was refunded, the void then failed: press Void again. */
  | 'refunded_not_voided'

/**
 * Void one layaway payment — or, with wholeVisit, every payment of the visit
 * it was paid together with (payment_group_id) — by reversal rows
 * (layaway_payment_void / _group_void, patches/0164). Owner / chain_admin /
 * manager, with a reason. A card run on the card MACHINE is refunded on the
 * machine by the clerk; a card taken on the card READER is refunded here,
 * through Stripe, before its payment is voided (patches/0239).
 */
export async function voidLayawayPaymentAction(input: {
  payment_id: string
  whole_visit: boolean
  reason: string
}): Promise<{ ok: true } | { ok: false; error: LayawayVoidError }> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId } = await requirePermission(tenantId, 'pos.layaway_void_payment')

  // Nothing typed = "No reason given" when this person may skip it (patches/0208).
  const reason =
    voidReasonOrDefault(String(input.reason ?? '').slice(0, 500), await voidReasonOptionalAt(tenantId)) ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(String(input.payment_id)) || reason.length < 3) {
    return { ok: false, error: reason.length < 3 ? 'void_reason_required' : 'validation_failed' }
  }

  const admin = createAdminClient()
  const { data: pay } = await admin
    .from('layaway_payments')
    .select('id, layaway_id, payment_group_id')
    .eq('id', input.payment_id)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (!pay) return { ok: false, error: 'payment_not_found' }

  const wholeVisit = input.whole_visit && !!pay.payment_group_id
  const refuse = (message: string): { ok: false; error: LayawayVoidError } => {
    const hit = VOID_ERRORS.find((e) => message.includes(e))
    if (!hit) console.error('[layaway.void]', message)
    return { ok: false, error: hit ?? 'generic' }
  }

  // The payments this void covers: the one, or every payment of its visit.
  let targetIds: string[] = [pay.id]
  if (wholeVisit) {
    const { data: group, error: groupErr } = await admin
      .from('layaway_payments')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('payment_group_id', pay.payment_group_id as string)
      .is('deleted_at', null)
      .gt('amount', 0)
      .order('layaway_id')
    if (groupErr) return refuse(groupErr.message)
    targetIds = (group ?? []).map((g) => g.id)
  }

  // Ask the database FIRST (p_check_only: every refusal, nothing written), so
  // a card is never refunded for a payment that cannot be voided. A payment
  // of the visit that is already voided is simply left out.
  type Check = { reader: boolean; amount: number; payment_intent: string | null; layaway_id: string }
  const checks: Array<{ id: string; check: Check }> = []
  for (const id of targetIds) {
    const { data: c, error: checkErr } = await admin.rpc('layaway_payment_void', {
      p_tenant_id: tenantId, p_payment_id: id, p_user_id: userId, p_reason: reason, p_check_only: true,
    })
    if (checkErr) {
      if (wholeVisit && checkErr.message.includes('payment_already_voided')) continue
      return refuse(checkErr.message)
    }
    checks.push({ id, check: c as Check })
  }
  if (checks.length === 0) return { ok: false, error: 'payment_not_found' }

  const touched = new Set<string>()
  if (!checks.some((c) => c.check.reader)) {
    // No card-reader payment: one transaction, as before.
    const { data, error } = wholeVisit
      ? await admin.rpc('layaway_payment_group_void', {
          p_tenant_id: tenantId, p_group_id: pay.payment_group_id as string, p_user_id: userId, p_reason: reason,
        })
      : await admin.rpc('layaway_payment_void', {
          p_tenant_id: tenantId, p_payment_id: pay.id, p_user_id: userId, p_reason: reason,
        })
    if (error) return refuse(error.message)
    for (const d of Array.isArray(data) ? (data as Array<{ layaway_id: string }>) : [data as { layaway_id: string }]) {
      touched.add(d.layaway_id)
    }
  } else {
    // A payment taken on the card reader (patches/0239): the card is refunded
    // through Stripe first, then that payment is voided with the refund's id —
    // one payment at a time, so each one's books match its card. The key makes
    // a second press return the same refund, never a second one.
    for (const { id, check } of checks) {
      let refundId: string | null = null
      if (check.reader) {
        try {
          const refund = await refundCardPayment({
            tenantId,
            paymentIntentId: check.payment_intent as string,
            amount: Number(check.amount),
            idempotencyKey: `layaway-void:${id}`,
            metadata: { layaway_payment_id: id, kind: 'layaway_payment_void' },
          })
          refundId = refund.id
        } catch (err) {
          console.error('[layaway.void] card refund failed', id, err instanceof Error ? err.message : err)
          for (const l of touched) revalidatePath(`/pos/layaways/${l}`)
          return { ok: false, error: 'card_refund_failed' }
        }
      }
      const { data, error } = await admin.rpc('layaway_payment_void', {
        p_tenant_id: tenantId, p_payment_id: id, p_user_id: userId, p_reason: reason,
        ...(refundId ? { p_card_refund: refundId } : {}),
      })
      if (error) {
        // The card was refunded but the payment still stands: say so. Pressing
        // Void again finishes it (the same refund comes back from Stripe).
        console.error('[layaway.void] void failed after refund', id, refundId, error.message)
        for (const l of touched) revalidatePath(`/pos/layaways/${l}`)
        return refundId ? { ok: false, error: 'refunded_not_voided' } : refuse(error.message)
      }
      touched.add((data as { layaway_id: string }).layaway_id)
    }
  }

  for (const id of touched) revalidatePath(`/pos/layaways/${id}`)
  revalidatePath('/pos/layaways')
  revalidatePath('/sessions')
  return { ok: true }
}

// ── Cancel layaway ─────────────────────────────────────────────────────────

/**
 * The fee a cancel keeps. Empty = the layaway's terms (paid × fee %). Any
 * other amount needs 'pos.layaway_cancel_fee' (Eddy, 2026-12-07: owner /
 * manager by default) — refund, store credit and move alike.
 */
function cancelFee(
  raw: FormDataEntryValue | null,
  lay: { paid_total: number | string; cancellation_fee_pct: number | string },
  permissions: ReadonlySet<string>,
): { ok: true; fee: number } | { ok: false; error: string } {
  const terms = defaultCancelFee(toMoney(lay.paid_total), toMoney(lay.cancellation_fee_pct))
  const text = String(raw ?? '').trim()
  if (text === '') return { ok: true, fee: terms }
  const fee = Number(text)
  if (!Number.isFinite(fee)) return { ok: false, error: 'validation_failed' }
  if (Math.round(fee * 100) === Math.round(terms * 100)) return { ok: true, fee: terms }
  if (!permissions.has('pos.layaway_cancel_fee')) return { ok: false, error: 'fee_not_allowed' }
  if (fee < 0 || fee > toMoney(lay.paid_total)) return { ok: false, error: 'move_bad_fee' }
  return { ok: true, fee: r2(fee) }
}

export async function cancelLayawayAction(
  formData: FormData,
): Promise<LayawayActionResult> {
  // Settings > General / 'settings.void_without_reason' (patches/0208).
  await fillVoidReason(formData)
  const parsed = layawayCancelSchema.safeParse({
    layaway_id: formData.get('layaway_id'),
    reason: formData.get('reason'),
    restock_items: formData.get('restock_items'),
  })
  if (!parsed.success) return { error: 'validation_failed' }
  const v = parsed.data

  const { lay } = await resolveLayawayScope(v.layaway_id)
  if (lay.status !== 'active') return { error: 'wrong_status' }

  const { userId, permissions } = await requirePermission(lay.tenant_id, 'pos.layaway_cancel')
  const feeCheck = cancelFee(formData.get('fee'), lay, permissions)
  if (!feeCheck.ok) return { error: feeCheck.error }

  // Guard first, service role second (rule 10). One transaction
  // (layaway_cancel_refund, patches/0238): the layaway cancelled, the cash
  // refund row (paid − fee), the sale voided and the pieces back — all or
  // nothing. It used to be four separate writes with no error checks.
  const { error } = await createAdminClient().rpc('layaway_cancel_refund', {
    p_tenant_id: lay.tenant_id,
    p_user_id: userId,
    p_layaway_id: lay.id,
    p_fee: r2(feeCheck.fee),
    p_reason: v.reason,
    p_restock: v.restock_items,
  })
  if (error) {
    const m = /(move_bad_fee|layaway_not_active|layaway_not_found)/.exec(error.message)
    if (!m) console.error('[layaway.cancel]', error.message)
    return { error: m ? (m[1] === 'layaway_not_active' ? 'wrong_status' : m[1]) : 'generic' }
  }

  revalidatePath(`/pos/layaways/${lay.id}`)
  revalidatePath('/pos/layaways')
  revalidatePath('/sessions')
  return { ok: true }
}

// ── Cancel and put the payments on store credit (patches/0204) ─────────────

export type CreditLayawayResult =
  | { ok: true; customerId: string; fee: number; credit: number; balance: number }
  | { ok: false; error: string }

/**
 * The customer defaulted (or does not want the layaway): cancel it and put
 * what they paid, less a fee, on THEIR store credit — one transaction
 * (layaway_cancel_to_credit): the ledger row moves the balance (rule 19), no
 * cash leaves the drawer. 'pos.layaway_cancel'.
 */
export async function cancelLayawayToCreditAction(formData: FormData): Promise<CreditLayawayResult> {
  // Settings > General / 'settings.void_without_reason' (patches/0208).
  await fillVoidReason(formData)
  const parsed = layawayCancelSchema.safeParse({
    layaway_id: formData.get('layaway_id'),
    reason: formData.get('reason'),
    restock_items: formData.get('restock_items'),
  })
  if (!parsed.success) return { ok: false, error: 'validation_failed' }
  const v = parsed.data

  const { lay } = await resolveLayawayScope(v.layaway_id)
  if (lay.status !== 'active') return { ok: false, error: 'wrong_status' }
  const { userId, permissions } = await requirePermission(lay.tenant_id, 'pos.layaway_cancel')
  const feeCheck = cancelFee(formData.get('fee'), lay, permissions)
  if (!feeCheck.ok) return { ok: false, error: feeCheck.error }
  const fee = feeCheck.fee

  // Guard first, service role second (rule 10). The function checks again:
  // active, has a customer, store credit on, fee 0 … paid.
  const { data, error } = await createAdminClient().rpc('layaway_cancel_to_credit', {
    p_tenant_id: lay.tenant_id,
    p_user_id: userId,
    p_layaway_id: lay.id,
    p_fee: r2(fee),
    p_reason: v.reason,
    p_restock: v.restock_items,
  })
  if (error) {
    const m = /(store_credit_disabled|store_credit_no_customer|move_bad_fee|layaway_not_active|layaway_not_found)/.exec(error.message)
    if (!m) console.error('[layaway.cancel_to_credit]', error.message)
    return { ok: false, error: m ? m[1] : 'credit_failed' }
  }
  const r = data as { fee: number; credit: number; balance: number; customer_id: string }

  revalidatePath(`/pos/layaways/${lay.id}`)
  revalidatePath('/pos/layaways')
  revalidatePath(`/customers/${r.customer_id}`)
  return { ok: true, customerId: r.customer_id, fee: toMoney(r.fee), credit: toMoney(r.credit), balance: toMoney(r.balance) }
}

// ── Cancel and move the payments to another layaway (patches/0193) ─────────

export type MoveLayawayResult =
  | { ok: true; toLayawayId: string; fee: number; moved: number; refund: number; toCompleted: boolean }
  | { ok: false; error: string }

/**
 * The customer does not want this layaway: cancel it and put what they paid,
 * less a fee, on another of THEIR active layaways — all in one transaction
 * (layaway_cancel_move). Whatever the other layaway does not owe is
 * refunded in cash like a plain cancellation. 'pos.layaway_cancel'.
 */
export async function moveLayawayPaymentsAction(formData: FormData): Promise<MoveLayawayResult> {
  // Settings > General / 'settings.void_without_reason' (patches/0208).
  await fillVoidReason(formData)
  const parsed = layawayCancelSchema.safeParse({
    layaway_id: formData.get('layaway_id'),
    reason: formData.get('reason'),
    restock_items: formData.get('restock_items'),
  })
  const toId = String(formData.get('to_layaway_id') ?? '')
  if (!parsed.success || !/^[0-9a-f-]{36}$/i.test(toId)) return { ok: false, error: 'validation_failed' }
  const v = parsed.data

  const { lay } = await resolveLayawayScope(v.layaway_id)
  if (lay.status !== 'active') return { ok: false, error: 'wrong_status' }
  const { userId, permissions } = await requirePermission(lay.tenant_id, 'pos.layaway_cancel')
  const feeCheck = cancelFee(formData.get('fee'), lay, permissions)
  if (!feeCheck.ok) return { ok: false, error: feeCheck.error }
  const fee = feeCheck.fee

  // Guard first, service role second (rule 10). The function checks again:
  // same shop, same customer, both active, fee 0 … paid.
  const { data, error } = await createAdminClient().rpc('layaway_cancel_move', {
    p_tenant_id: lay.tenant_id,
    p_user_id: userId,
    p_from_id: lay.id,
    p_to_id: toId,
    p_fee: r2(fee),
    p_reason: v.reason,
    p_restock: v.restock_items,
  })
  if (error) {
    const m = /(move_same_layaway|move_other_customer|move_bad_fee|layaway_not_active|layaway_not_found)/.exec(error.message)
    return { ok: false, error: m ? m[1] : 'move_failed' }
  }
  const r = data as { fee: number; moved: number; refund: number; to_completed: boolean }

  revalidatePath(`/pos/layaways/${lay.id}`)
  revalidatePath(`/pos/layaways/${toId}`)
  revalidatePath('/pos/layaways')
  revalidatePath('/sessions')
  return { ok: true, toLayawayId: toId, fee: toMoney(r.fee), moved: toMoney(r.moved), refund: toMoney(r.refund), toCompleted: !!r.to_completed }
}

// ── Take items off an open layaway (patches/0210) ──────────────────────────

export type RemoveItemsPreview =
  | {
      ok: true
      merchandise: number
      taxBefore: number
      taxAfter: number
      totalBefore: number
      totalAfter: number
      paid: number
      /** What was paid beyond the new total: goes back to the customer. */
      refund: number
      balanceAfter: number
      completes: boolean
    }
  | { ok: false; error: string }

export type RemoveItemsResult =
  | { ok: true; refund: number; refundMethod: string | null; completed: boolean; customerId: string | null }
  | { ok: false; error: string; detail?: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function itemIdsOf(raw: unknown): string[] | null {
  const list = Array.isArray(raw) ? raw : null
  if (!list || list.length === 0 || list.length > 200) return null
  const ids = [...new Set(list.map(String))]
  return ids.every((id) => UUID_RE.test(id)) ? ids.sort() : null
}

/** The errors layaway_remove_items raises that the screen explains. */
const REMOVE_ERRORS =
  /(layaway_not_active|layaway_not_found|remove_bad_items|remove_all_use_cancel|remove_total_negative|remove_refund_method|remove_refund_mismatch|store_credit_disabled|store_credit_no_customer|void_reason_required)/

async function removeItemsRpc(args: {
  tenantId: string
  userId: string
  layawayId: string
  itemIds: string[]
  reason: string
  restock: boolean
  refundMethod: string | null
  dry: boolean
  cardRefunded?: number | null
}): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  // Guard first (the caller), service role second (rule 10). The function
  // checks the layaway, the lines and the refund again.
  const { data, error } = await createAdminClient().rpc('layaway_remove_items', {
    p_tenant_id: args.tenantId,
    p_user_id: args.userId,
    p_layaway_id: args.layawayId,
    p_sale_item_ids: args.itemIds,
    p_reason: args.reason,
    p_restock: args.restock,
    p_refund_method: args.refundMethod ?? '',
    p_dry: args.dry,
    p_card_refunded: args.cardRefunded ?? undefined,
  })
  if (error) {
    const m = REMOVE_ERRORS.exec(error.message)
    if (!m) console.error('[layaway.remove_items]', error.message)
    return { ok: false, error: m ? m[1] : 'remove_failed' }
  }
  return { ok: true, data: (data ?? {}) as Record<string, unknown> }
}

/**
 * The numbers of taking these items off, from the database itself (the
 * function's dry run): new total and tax, what stays paid, what goes back.
 * 'pos.layaway_cancel'.
 */
export async function previewRemoveItemsAction(layawayId: string, saleItemIds: string[]): Promise<RemoveItemsPreview> {
  const ids = itemIdsOf(saleItemIds)
  if (!UUID_RE.test(layawayId) || !ids) return { ok: false, error: 'validation_failed' }
  const { lay } = await resolveLayawayScope(layawayId)
  if (lay.status !== 'active') return { ok: false, error: 'layaway_not_active' }
  const { userId } = await requirePermission(lay.tenant_id, 'pos.layaway_cancel')
  const r = await removeItemsRpc({
    tenantId: lay.tenant_id, userId, layawayId: lay.id, itemIds: ids,
    reason: '', restock: false, refundMethod: null, dry: true,
  })
  if (!r.ok) return r
  const d = r.data
  return {
    ok: true,
    merchandise: toMoney(d.merchandise as number),
    taxBefore: toMoney(d.tax_before as number),
    taxAfter: toMoney(d.tax_after as number),
    totalBefore: toMoney(d.total_before as number),
    totalAfter: toMoney(d.total_after as number),
    paid: toMoney(d.paid as number),
    refund: toMoney(d.refund as number),
    balanceAfter: toMoney(d.balance_after as number),
    completes: d.completes === true,
  }
}

/**
 * Take items off an open layaway (Eddy, 2026-12-09): the pieces go back in
 * stock, the layaway is priced again on what is left, and the money paid
 * STAYS on it. Paid beyond the new total goes back (cash, card or store
 * credit) and the layaway is paid off. All in layaway_remove_items; a card
 * refund goes to Stripe first, with keys that make a retry safe.
 * 'pos.layaway_cancel'.
 */
export async function removeLayawayItemsAction(formData: FormData): Promise<RemoveItemsResult> {
  // Settings > General / 'settings.void_without_reason' (patches/0208).
  await fillVoidReason(formData)
  const parsed = layawayCancelSchema.safeParse({
    layaway_id: formData.get('layaway_id'),
    reason: formData.get('reason'),
    restock_items: formData.get('restock_items'),
  })
  let rawIds: unknown = null
  try {
    rawIds = JSON.parse(String(formData.get('item_ids') ?? ''))
  } catch {
    rawIds = null
  }
  const ids = itemIdsOf(rawIds)
  const methodRaw = String(formData.get('refund_method') ?? '').trim()
  const method = methodRaw === '' ? null : methodRaw
  if (!parsed.success || !ids || (method !== null && !['cash', 'card', 'store_credit'].includes(method))) {
    return { ok: false, error: 'validation_failed' }
  }
  const v = parsed.data

  const { lay } = await resolveLayawayScope(v.layaway_id)
  if (lay.status !== 'active') return { ok: false, error: 'layaway_not_active' }
  const { supabase, userId } = await requirePermission(lay.tenant_id, 'pos.layaway_cancel')
  const base = {
    tenantId: lay.tenant_id, userId, layawayId: lay.id, itemIds: ids,
    reason: v.reason, restock: v.restock_items, refundMethod: method,
  }

  // What goes back, from the database's own math.
  const plan = await removeItemsRpc({ ...base, dry: true })
  if (!plan.ok) return plan
  const refund = toMoney(plan.data.refund as number)
  if (refund > 0 && !method) return { ok: false, error: 'remove_refund_method' }

  let cardRefunded: number | null = null
  if (refund > 0 && method === 'card') {
    // Only the layaway's reader (Stripe) charges can be refunded by Sol Jewelry Suite.
    const loaded = await loadRefundableCharges(supabase, lay.tenant_id, lay.sale_id)
    if (!loaded.ok) return { ok: false, error: 'cardRefundFailed', detail: loaded.error }
    const available = totalRefundable(loaded.charges)
    const cardPlan = planCardRefund(loaded.charges, refund)
    if (available <= 0 || cardPlan.short > 0) {
      return { ok: false, error: 'cardRefundShort', detail: available.toFixed(2) }
    }
    // The same items + amount give the same keys: pressing again after a
    // failure never refunds a charge twice.
    const run = await runCardRefunds({
      supabase,
      tenantId: lay.tenant_id,
      allocations: cardPlan.allocations,
      charges: loaded.charges,
      keyPrefix: `layaway-items:${lay.id}:${ids.join('.').slice(0, 120)}:${Math.round(refund * 100)}`,
    })
    if (run.failed) {
      await logAudit({
        tenantId: lay.tenant_id,
        userId,
        action: 'card_refund_failed',
        tableName: 'sale_payments',
        recordId: run.failed.paymentId,
        changes: { sale_id: lay.sale_id, layaway_id: lay.id, at: 'layaway_remove_items', message: run.failed.message, refunded_before_failure: run.refunded, refund_ids: run.refundIds },
      })
      // Nothing is written on the layaway until the whole refund went back.
      return {
        ok: false,
        error: run.refunded > 0 ? 'cardRefundPartialRetry' : 'cardRefundFailed',
        detail: run.refunded > 0 ? `${run.refunded.toFixed(2)} / ${refund.toFixed(2)}` : run.failed.message,
      }
    }
    cardRefunded = run.refunded
  }

  const done = await removeItemsRpc({ ...base, dry: false, cardRefunded })
  if (!done.ok) {
    if (cardRefunded) {
      // The card money already went back: say so, loudly, in the log.
      await logAudit({
        tenantId: lay.tenant_id,
        userId,
        action: 'stripe_payment_needs_refund',
        tableName: 'layaways',
        recordId: lay.id,
        changes: { at: 'layaway_remove_items', card_refunded: cardRefunded, error: done.error, sale_item_ids: ids },
      })
    }
    return done
  }
  const d = done.data
  const completed = d.completes === true

  if (completed) {
    await logAudit({
      tenantId: lay.tenant_id,
      userId,
      action: 'layaway_complete',
      tableName: 'layaways',
      recordId: lay.id,
      changes: { total_due: d.total_after, paid_total: toMoney(d.paid as number) - refund, by: 'layaway_remove_items' },
    })
    await afterSaleCompleted({ tenantId: lay.tenant_id, saleId: lay.sale_id })
  }

  const customerId = (d.customer_id as string | null) ?? null
  revalidatePath(`/pos/layaways/${lay.id}`)
  revalidatePath('/pos/layaways')
  revalidatePath(`/pos/sales/${lay.sale_id}`)
  revalidatePath('/sessions')
  if (customerId) revalidatePath(`/customers/${customerId}`)
  return { ok: true, refund, refundMethod: (d.refund_method as string | null) ?? null, completed, customerId }
}
