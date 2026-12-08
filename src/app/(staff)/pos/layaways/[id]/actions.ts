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
import { layawayAddPayment, layawayAddTenders, posErrorKey } from '@/lib/pos/money'
import { planTenders } from '@/lib/pos/tenders'
import { afterLayawayPayment } from '@/lib/pos/layaway-payment-after'
import { defaultCancelFee } from '@/lib/pos/layaway-move'
import { startTicketReaderCharge, type StartTicketReaderResult } from '@/lib/pos/reader-charges-server'
import { createAdminClient } from '@/lib/supabase/admin'
import type {
  LayawayStatus,
  PaymentMethod,
  SaleStatus,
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
    const booked = await layawayAddTenders({
      tenantId: lay.tenant_id,
      userId,
      layawayId: lay.id,
      lines: planned.plan.lines,
      notes: v.notes ?? null,
    })
    if (!booked.ok) return { error: posErrorKey(booked.error) }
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
  'payment_already_voided',
  'layaway_not_active',
  // A paid-off layaway reopens on a void (patches/0205), except:
  'layaway_reopen_consignment',
  'layaway_reopen_firearm',
  'layaway_reopen_loyalty',
] as const
export type LayawayVoidError = (typeof VOID_ERRORS)[number] | 'validation_failed' | 'generic'

/**
 * Void one layaway payment — or, with wholeVisit, every payment of the visit
 * it was paid together with (payment_group_id) — by reversal rows
 * (layaway_payment_void / _group_void, patches/0164). Owner / chain_admin /
 * manager, with a reason. Moves no card money: a card is refunded on the
 * machine it was run on.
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

  const { data, error } =
    input.whole_visit && pay.payment_group_id
      ? await admin.rpc('layaway_payment_group_void', {
          p_tenant_id: tenantId, p_group_id: pay.payment_group_id, p_user_id: userId, p_reason: reason,
        })
      : await admin.rpc('layaway_payment_void', {
          p_tenant_id: tenantId, p_payment_id: pay.id, p_user_id: userId, p_reason: reason,
        })
  if (error) {
    const hit = VOID_ERRORS.find((e) => error.message.includes(e))
    if (!hit) console.error('[layaway.void]', error.message)
    return { ok: false, error: hit ?? 'generic' }
  }

  const touched = Array.isArray(data)
    ? (data as Array<{ layaway_id: string }>).map((d) => d.layaway_id)
    : [(data as { layaway_id: string }).layaway_id]
  for (const id of new Set(touched)) revalidatePath(`/pos/layaways/${id}`)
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

  const { supabase, userId, permissions } = await requirePermission(
    lay.tenant_id,
    'pos.layaway_cancel',
  )
  const feeCheck = cancelFee(formData.get('fee'), lay, permissions)
  if (!feeCheck.ok) return { error: feeCheck.error }

  // Mark layaway cancelled.
  await supabase
    .from('layaways')
    .update({
      status: 'cancelled' as LayawayStatus,
      cancelled_at: new Date().toISOString(),
      updated_by: userId,
    })
    .eq('id', lay.id)
    .eq('tenant_id', lay.tenant_id)

  // Restock items if requested.
  if (v.restock_items) {
    const { data: items } = await supabase
      .from('sale_items')
      .select('inventory_item_id')
      .eq('sale_id', lay.sale_id)
      .is('deleted_at', null)
    for (const it of items ?? []) {
      if (!it.inventory_item_id) continue
      await supabase
        .from('inventory_items')
        .update({ status: 'available', updated_by: userId })
        .eq('id', it.inventory_item_id)
        .eq('tenant_id', lay.tenant_id)
        .in('status', ['held', 'sold'])
    }
  }

  // Refund = paid − fee (the terms' fee unless someone allowed changed it).
  const paid = toMoney(lay.paid_total)
  const fee = feeCheck.fee
  const refund = r2(Math.max(0, paid - fee))

  if (refund > 0) {
    // Log a NEGATIVE-amount layaway_payment as the refund reversing entry.
    await supabase.from('layaway_payments').insert({
      layaway_id: lay.id,
      tenant_id: lay.tenant_id,
      amount: -refund,
      payment_method: 'cash',
      card_present_status: 'not_used',
      notes: `cancellation_refund (fee withheld: ${fee.toFixed(2)})`,
      performed_by: userId,
    })
  }

  // Also flip the parent sale to voided so it doesn't show up in active books.
  await supabase
    .from('sales')
    .update({
      status: 'voided' as SaleStatus,
      is_locked: true,
      updated_by: userId,
    })
    .eq('id', lay.sale_id)
    .eq('tenant_id', lay.tenant_id)

  await logAudit({
    tenantId: lay.tenant_id,
    userId,
    action: 'layaway_cancel',
    tableName: 'layaways',
    recordId: lay.id,
    changes: {
      reason: v.reason,
      restock_items: v.restock_items,
      paid_total: paid,
      fee,
      refund,
    },
  })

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
