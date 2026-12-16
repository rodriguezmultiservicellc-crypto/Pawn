'use server'

import { fillVoidReason } from '@/lib/voids/reason-server'

import { isLightspeedOwned } from '@/lib/imports/lightspeed-owned'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import {
  saleAddPaymentSchema,
  saleVoidSchema,
} from '@/lib/validations/pos'
import { logAudit } from '@/lib/audit'
import { computeBalance, r2, toMoney } from '@/lib/pos/cart'
import { afterSaleCompleted, posErrorKey, saleAddExternalCard, saleAddPayment, saleAddTenders, saleComplete } from '@/lib/pos/money'
import { planTenders } from '@/lib/pos/tenders'
import { externalCardSchema } from '@/lib/pos/card'
import {
  createCardPresentPaymentIntent,
  processPaymentIntentOnReader,
} from '@/lib/stripe/terminal'
import { loadShopReader } from '@/lib/pos/reader-server'
import { cardIdGate, recordCardIdCheck, type CardIdPass } from '@/lib/pos/card-id-server'
import { cardPartOf } from '@/lib/pos/card-id'
import { planCardRefund, totalRefundable } from '@/lib/pos/card-refund'
import { loadRefundableCharges, runCardRefunds } from '@/lib/pos/card-refund-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { settleSaleCardPayment } from '@/lib/pos/card-settle'
import {
  recordEarnClawback,
  recordRedeemUndo,
  recordRedemption,
} from '@/lib/loyalty/events'
import { computeRedemptionDiscount } from '@/lib/loyalty/math'
import { restoreForSale as restoreStoreCreditForSale } from '@/lib/store-credit/events'
import type { PaymentMethod, SaleStatus } from '@/types/database-aliases'

export type SaleActionResult = {
  error?: string
  ok?: boolean
  /** Extra text for the error (e.g. Stripe's refund message). */
  detail?: string
  /** Cash handed back (tenders, patches/0196). */
  change?: number
}

async function resolveSaleScope(saleId: string) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: sale } = await ctx.supabase
    .from('sales')
    .select(
      'id, tenant_id, status, total, paid_total, returned_total, sale_kind, is_locked, customer_id, subtotal, discount_amount, tax_amount',
    )
    .eq('id', saleId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!sale) redirect('/sessions')
  const { supabase, userId } = await requirePermission(
    sale.tenant_id,
    'pos.sell',
  )
  return { sale, supabase, userId, tenantId: sale.tenant_id }
}

// ── Add payment ────────────────────────────────────────────────────────────

export async function addPaymentAction(
  formData: FormData,
): Promise<SaleActionResult> {
  // A card run on the shop's own card machine (patches/0085) — settled at
  // once, no PaymentIntent. Everything else falls through to the path below.
  if (formData.get('card_entry') === 'external') return addExternalCardPayment(formData)
  // Tenders (patches/0196): a payment type, or Split.
  const tendersRaw = formData.get('tenders')
  if (typeof tendersRaw === 'string' && tendersRaw.trim() !== '') return addTendersPayment(formData, tendersRaw)
  const parsed = saleAddPaymentSchema.safeParse({
    sale_id: formData.get('sale_id'),
    amount: formData.get('amount'),
    payment_method: formData.get('payment_method') ?? 'cash',
    reader_id: formData.get('reader_id'),
    notes: formData.get('notes'),
  })
  if (!parsed.success) return { error: 'validationFailed' }
  const v = parsed.data

  const { sale, userId, tenantId } = await resolveSaleScope(v.sale_id)
  if (sale.status !== 'open') return { error: 'saleNotOpen' }
  // Cheap early refusal before a PaymentIntent is created; the database
  // re-checks under a row lock (pending card tenders included).
  if (r2(v.amount) > computeBalance({ total: sale.total, paid_total: sale.paid_total })) {
    return { error: 'paymentExceedsBalance' }
  }

  // Card path: create the PaymentIntent first; failure short-circuits the
  // payment row. Cash/check go straight to the database function.
  let paymentIntentId: string | null = null
  let cardStatus: 'pending' | 'not_used' = 'not_used'
  // A reader card goes to the shop's paired reader (patches/0086) — never to
  // a reader id typed in the browser.
  const shopReader = v.payment_method === 'card' ? await loadShopReader(tenantId) : null
  if (v.payment_method === 'card' && !shopReader) return { error: 'readerNotPaired' }
  // ID for card payments (patches/0284): before the card is charged.
  let idPass: CardIdPass | null = null
  if (v.payment_method === 'card') {
    const gate = await cardIdGate({ tenantId, userId, kind: 'sale', customerId: sale.customer_id, cardAmount: v.amount })
    if (!gate.ok) return { error: gate.error }
    idPass = gate.pass
  }
  if (v.payment_method === 'card') {
    try {
      const pi = await createCardPresentPaymentIntent({
        tenantId,
        amount: v.amount,
        saleId: sale.id,
        description: `Sale ${sale.id}`,
      })
      paymentIntentId = pi.id
      cardStatus = 'pending'
    } catch (e) {
      const msg =
        e instanceof Error ? e.message : 'tenant_stripe_not_connected'
      if (msg !== 'tenant_stripe_not_connected') {
        console.error('[pos.addPayment] PaymentIntent not created', sale.id, msg)
      }
      return {
        error:
          msg === 'tenant_stripe_not_connected'
            ? 'tenantStripeNotConnected'
            : 'generic',
      }
    }
  }

  // One database function writes the tender and moves paid_total in place
  // under a row lock (patches/0076). A card tender is only a PaymentIntent
  // at this point: it is stored 'pending' and stays OUT of paid_total until
  // it settles (Stripe webhook, or a manager confirming — card-settle.ts).
  const paid = await saleAddPayment({
    tenantId,
    userId,
    saleId: sale.id,
    amount: v.amount,
    method: v.payment_method as PaymentMethod,
    paymentIntentId,
    readerId: shopReader?.readerId ?? null,
    notes: v.notes ?? null,
  })
  if (!paid.ok) {
    if (paymentIntentId) {
      // The reader never saw this intent; leave a trace for reconciliation.
      console.error('[pos.addPayment] refused after PaymentIntent created', paymentIntentId, paid.error)
    }
    return { error: posErrorKey(paid.error) }
  }
  const newPaid = paid.data.paidTotal
  await recordCardIdCheck({ tenantId, userId, pass: idPass, recordId: sale.id, paymentRef: `sale_payment:${paid.data.paymentId}` })

  await logAudit({
    tenantId,
    userId,
    action: 'sale_payment_add',
    tableName: 'sale_payments',
    recordId: sale.id,
    changes: {
      amount: v.amount,
      payment_method: v.payment_method,
      card_present_status: cardStatus,
      paid_total: newPaid,
    },
  })

  // Hand the intent to the reader. If the reader is offline the tender stays
  // pending; "Check reader" / "Cancel card charge" on the payment row (or the
  // webhook, or a manager's confirmation) finish it.
  if (shopReader && paymentIntentId) {
    await processPaymentIntentOnReader({
      tenantId,
      readerId: shopReader.readerId,
      paymentIntentId,
      askForTip: shopReader.tipsEnabled,
    }).catch((e) =>
      console.error('[pos.addPayment] process_payment_intent failed', e instanceof Error ? e.message : e),
    )
  }

  revalidatePath(`/pos/sales/${sale.id}`)
  revalidatePath('/sessions')
  return { ok: true }
}

/**
 * One payment of several tenders, or of one of the shop's payment types
 * (patches/0196): planned against the amount, booked in one transaction by
 * sale_add_tenders. With `rest_on_reader` what they leave goes to the card
 * reader through the reader path above, as its own card payment.
 */
async function addTendersPayment(formData: FormData, tendersRaw: string): Promise<SaleActionResult> {
  const base = saleAddPaymentSchema.pick({ sale_id: true, amount: true, notes: true }).safeParse({
    sale_id: formData.get('sale_id'),
    amount: formData.get('amount'),
    notes: formData.get('notes'),
  })
  if (!base.success) return { error: 'validationFailed' }
  const v = base.data
  const { sale, userId, tenantId } = await resolveSaleScope(v.sale_id)
  if (sale.status !== 'open') return { error: 'saleNotOpen' }
  if (r2(v.amount) > computeBalance({ total: sale.total, paid_total: sale.paid_total })) {
    return { error: 'paymentExceedsBalance' }
  }
  const restOnReader = formData.get('rest_on_reader') === '1'
  const planned = planTenders(tendersRaw, v.amount)
  if (!planned.ok) return { error: planned.error }
  if (planned.plan.remaining > 0 && !restOnReader) return { error: 'balanceRemaining' }

  // ID for card payments (patches/0284): the card machine / card-type part +
  // what goes on the reader, before anything is booked. The reader's share is
  // checked again by the reader path.
  const machineCard = cardPartOf(planned.plan.lines)
  const idGate = await cardIdGate({ tenantId, userId, kind: 'sale', customerId: sale.customer_id, cardAmount: machineCard + planned.plan.remaining })
  if (!idGate.ok) return { error: idGate.error }

  if (planned.plan.lines.length > 0) {
    const paid = await saleAddTenders({ tenantId, userId, saleId: sale.id, lines: planned.plan.lines })
    if (!paid.ok) return { error: posErrorKey(paid.error) }
    if (machineCard > 0) await recordCardIdCheck({ tenantId, userId, pass: idGate.pass, recordId: sale.id, paymentRef: `sale:${sale.id}:tenders` })
    await logAudit({
      tenantId,
      userId,
      action: 'sale_payment_add',
      tableName: 'sale_payments',
      recordId: sale.id,
      changes: {
        tenders: planned.plan.lines.map((l) => ({ method: l.method, amount: l.amount, type_id: l.type_id, reference: l.reference })),
        paid_total: paid.data.paidTotal,
        ...(planned.plan.remaining > 0 ? { rest_on_reader: planned.plan.remaining } : {}),
      },
    })
  }

  if (planned.plan.remaining > 0) {
    const rest = new FormData()
    rest.set('sale_id', sale.id)
    rest.set('amount', planned.plan.remaining.toFixed(2))
    rest.set('payment_method', 'card')
    if (v.notes) rest.set('notes', v.notes)
    return addPaymentAction(rest)
  }
  revalidatePath(`/pos/sales/${sale.id}`)
  revalidatePath('/sessions')
  return { ok: true, change: planned.plan.change }
}

async function addExternalCardPayment(formData: FormData): Promise<SaleActionResult> {
  const amount = saleAddPaymentSchema.pick({ sale_id: true, amount: true, notes: true }).safeParse({
    sale_id: formData.get('sale_id'),
    amount: formData.get('amount'),
    notes: formData.get('notes'),
  })
  if (!amount.success) return { error: 'validationFailed' }
  const card = externalCardSchema.safeParse({
    last4: formData.get('card_last4') ?? '',
    brand: formData.get('card_brand') ?? '',
    auth_code: formData.get('card_auth_code'),
  })
  if (!card.success) return { error: 'cardDetailsInvalid' }

  const { sale, userId, tenantId } = await resolveSaleScope(amount.data.sale_id)
  if (sale.status !== 'open') return { error: 'saleNotOpen' }

  // ID for card payments (patches/0284).
  const idGate = await cardIdGate({ tenantId, userId, kind: 'sale', customerId: sale.customer_id, cardAmount: amount.data.amount })
  if (!idGate.ok) return { error: idGate.error }

  // The database re-checks the balance under a row lock (pending cards included).
  const paid = await saleAddExternalCard({
    tenantId,
    userId,
    saleId: sale.id,
    amount: amount.data.amount,
    last4: card.data.last4,
    brand: card.data.brand,
    authCode: card.data.auth_code,
    notes: amount.data.notes ?? null,
  })
  if (!paid.ok) return { error: posErrorKey(paid.error) }
  await recordCardIdCheck({ tenantId, userId, pass: idGate.pass, recordId: sale.id, paymentRef: `sale:${sale.id}:card_machine` })

  await logAudit({
    tenantId,
    userId,
    action: 'sale_payment_add',
    tableName: 'sale_payments',
    recordId: sale.id,
    changes: {
      amount: amount.data.amount,
      payment_method: 'card',
      card_entry: 'external',
      card_brand: card.data.brand,
      card_last4: card.data.last4,
      paid_total: paid.data.paidTotal,
    },
  })

  revalidatePath(`/pos/sales/${sale.id}`)
  revalidatePath('/sessions')
  return { ok: true }
}

// ── Complete sale ──────────────────────────────────────────────────────────

export async function completeSaleAction(
  saleId: string,
): Promise<SaleActionResult> {
  if (!saleId) return { error: 'missing_sale_id' }
  const { sale, userId, tenantId } = await resolveSaleScope(saleId)
  if (sale.status !== 'open') return { error: 'saleNotOpen' }

  // The database re-reads the sale under a row lock: open, and settled money
  // (paid_total; a pending card is not in it) covers the total in cents.
  const done = await saleComplete({ tenantId, userId, saleId: sale.id })
  if (!done.ok) return { error: posErrorKey(done.error) }
  if (!done.data.completed) return { error: 'saleAlreadyCompleted' }

  await logAudit({
    tenantId,
    userId,
    action: 'sale_complete',
    tableName: 'sales',
    recordId: sale.id,
    changes: { total: sale.total },
  })

  // Loyalty earn + referral (gated on settings.loyalty_enabled; idempotent).
  await afterSaleCompleted({ tenantId, saleId: sale.id })

  revalidatePath(`/pos/sales/${sale.id}`)
  revalidatePath('/sessions')
  return { ok: true }
}

// ── Void sale ──────────────────────────────────────────────────────────────

export async function voidSaleAction(
  formData: FormData,
): Promise<SaleActionResult> {
  // Settings > General / 'settings.void_without_reason' (patches/0208).
  await fillVoidReason(formData)
  const parsed = saleVoidSchema.safeParse({
    sale_id: formData.get('sale_id'),
    reason: formData.get('reason'),
  })
  if (!parsed.success) return { error: 'validationFailed' }
  const v = parsed.data

  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  const { data: sale } = await ctx.supabase
    .from('sales')
    .select(
      'id, tenant_id, status, total, paid_total, returned_total, customer_id, legacy_ref',
    )
    .eq('id', v.sale_id)
    .is('deleted_at', null)
    .maybeSingle()
  if (!sale) redirect('/sessions')
  if (sale.status === 'voided') return { error: 'already_voided' }
  // An imported (Lightspeed) sale lives in Lightspeed: a void there reaches
  // Sol Jewelry Suite with the next import (patches/0145) — unless it is a layaway
  // that moved here (patches/0148).
  if (await isLightspeedOwned(ctx.supabase, sale)) return { error: 'importedSale' }
  // A void gives back everything still on the sale's cards and every store
  // credit spent on it. A sale that already has a return was refunded for
  // those goods once: voiding it would pay the customer again. Only an open
  // sale, or a completed one nothing was returned on, is voided; what is
  // left of a returned sale goes back with another return.
  const voidable =
    sale.status === 'open' ||
    (sale.status === 'completed' && toMoney(sale.returned_total) === 0)
  if (!voidable) return { error: 'voidHasReturns' }

  const { supabase, userId } = await requirePermission(
    sale.tenant_id,
    'pos.void_sale',
  )

  // The sale of an ACTIVE layaway is not voided here: the layaway would stay
  // active and keep taking payments on a voided sale. Cancelling the layaway
  // voids its sale and figures what goes back.
  const { data: activeLayaways, error: layErr } = await supabase
    .from('layaways')
    .select('id')
    .eq('sale_id', sale.id)
    .eq('tenant_id', sale.tenant_id)
    .eq('status', 'active')
    .is('deleted_at', null)
    .limit(1)
  if (layErr) {
    console.error('[pos.voidSale] layaway check failed — sale NOT voided', sale.id, layErr.message)
    return { error: 'generic' }
  }
  if ((activeLayaways ?? []).length > 0) return { error: 'voidLayawayActive' }

  // Card refunds FIRST (reader / Stripe charges only — a card-machine
  // payment is refunded on the machine). If Stripe refuses any refund the
  // sale is NOT voided: the clerk sees why, and pressing Void again retries
  // only what is still unrefunded — the idempotency key means Stripe never
  // refunds the same charge twice.
  const loaded = await loadRefundableCharges(supabase, sale.tenant_id, sale.id)
  if (!loaded.ok) return { error: 'cardRefundFailed', detail: loaded.error }
  // A charge a return already refunded in full has nothing left: mark it.
  for (const c of loaded.charges) {
    if (c.remaining <= 0) {
      await supabase
        .from('sale_payments')
        .update({ card_present_status: 'refunded' })
        .eq('id', c.paymentId)
        .eq('tenant_id', sale.tenant_id)
    }
  }
  const plan = planCardRefund(loaded.charges, totalRefundable(loaded.charges))
  const run = await runCardRefunds({
    supabase,
    tenantId: sale.tenant_id,
    allocations: plan.allocations,
    charges: loaded.charges,
    keyPrefix: `void:${sale.id}`,
  })
  if (run.failed) {
    console.error('[pos.voidSale] card refund failed — sale NOT voided', run.failed)
    await logAudit({
      tenantId: sale.tenant_id,
      userId,
      action: 'card_refund_failed',
      tableName: 'sale_payments',
      recordId: run.failed.paymentId,
      changes: { sale_id: sale.id, at: 'void', message: run.failed.message, refunded_before_failure: run.refunded },
    })
    return { error: 'cardRefundFailed', detail: run.failed.message }
  }

  // Update sale -> voided + locked. Only while it is still what was checked
  // above (open, or completed): a second click, or a return that landed
  // meanwhile, changes nothing and is told so.
  const { data: voidedRows, error: upErr } = await supabase
    .from('sales')
    .update({
      status: 'voided' as SaleStatus,
      is_locked: true,
      updated_by: userId,
      void_reason: v.reason,
      voided_at: new Date().toISOString(),
      voided_by: userId,
    })
    .eq('id', sale.id)
    .eq('tenant_id', sale.tenant_id)
    .in('status', ['open', 'completed'])
    .select('id')
  if (upErr) {
    console.error('[pos.voidSale] sale update failed', sale.id, upErr.message)
    return { error: 'generic' }
  }
  if ((voidedRows ?? []).length === 0) return { error: 'saleChanged' }

  // Restock any inventory items linked to this sale (only flip back if
  // currently 'sold' or 'held' — don't trample a status the receiving side
  // already set).
  const { data: items } = await supabase
    .from('sale_items')
    .select('inventory_item_id')
    .eq('sale_id', sale.id)
    .is('deleted_at', null)
  for (const it of items ?? []) {
    if (!it.inventory_item_id) continue
    await supabase
      .from('inventory_items')
      .update({ status: 'available', updated_by: userId })
      .eq('id', it.inventory_item_id)
      .eq('tenant_id', sale.tenant_id)
      .in('status', ['sold', 'held'])
  }

  await logAudit({
    tenantId: sale.tenant_id,
    userId,
    action: 'sale_void',
    tableName: 'sales',
    recordId: sale.id,
    changes: { reason: v.reason, total: sale.total, card_refunded: run.refunded, refund_ids: run.refundIds },
  })

  // ── Store credit: put every redemption on this sale back ───────────────
  //
  // The payment rows stay on the voided sale as history — same as the card
  // refund above, which leaves its row and marks it refunded. What matters
  // is that the customer gets their credit back. Not gated on
  // settings.store_credit_enabled: a shop that switched the module off
  // after taking someone's credit still owes it.
  if (sale.customer_id) {
    const restored = await restoreStoreCreditForSale({
      admin: createAdminClient(),
      tenantId: sale.tenant_id,
      saleId: sale.id,
      performedBy: userId,
    })
    if (restored.restoredCount > 0) {
      await logAudit({
        tenantId: sale.tenant_id,
        userId,
        action: 'store_credit_restore',
        tableName: 'store_credit_events',
        recordId: sale.id,
        changes: {
          reason: 'sale_voided',
          customer_id: sale.customer_id,
          restored_count: restored.restoredCount,
          restored_amount: restored.restoredAmount,
        },
      })
      revalidatePath(`/customers/${sale.customer_id}`)
    }
  }

  // ── Loyalty clawback + redemption reversal (gated) ─────────────────────
  if (sale.customer_id) {
    const admin = createAdminClient()
    const { data: settings } = await admin
      .from('settings')
      .select('loyalty_enabled')
      .eq('tenant_id', sale.tenant_id)
      .maybeSingle()
    if (settings?.loyalty_enabled) {
      // 1. Sum any earn_sale rows posted for this sale → clawback that much.
      const { data: earnRows } = await admin
        .from('loyalty_events')
        .select('points_delta')
        .eq('source_kind', 'sale')
        .eq('source_id', sale.id)
        .eq('kind', 'earn_sale')
      const earnedPoints = (earnRows ?? []).reduce(
        (acc, r) => acc + r.points_delta,
        0,
      )
      if (earnedPoints > 0) {
        await recordEarnClawback({
          admin,
          tenantId: sale.tenant_id,
          customerId: sale.customer_id,
          sourceKind: 'sale',
          sourceId: sale.id,
          pointsToClaw: earnedPoints,
          reason: 'sale_voided',
        })
      }

      // 2. Reverse every redeem_pos row tied to this sale (one undo each).
      const { data: redemptions } = await admin
        .from('loyalty_events')
        .select('id, points_delta')
        .eq('source_kind', 'sale')
        .eq('source_id', sale.id)
        .eq('kind', 'redeem_pos')
      for (const r of redemptions ?? []) {
        // points_delta is negative (e.g. -1000); restore is the absolute value.
        await recordRedeemUndo({
          admin,
          tenantId: sale.tenant_id,
          customerId: sale.customer_id,
          originalEventId: r.id,
          saleId: sale.id,
          pointsToRestore: Math.abs(r.points_delta),
          reason: 'sale_voided',
          performedBy: userId,
        })
      }
    }
  }

  revalidatePath(`/pos/sales/${sale.id}`)
  revalidatePath('/sessions')
  return { ok: true }
}

// ── Manager confirms a card tender was approved ────────────────────────────
//
// The normal path is the Stripe webhook (payment_intent.succeeded) settling
// the tender on its own. This is the manual path for when the reader shows
// "approved" but the webhook has not written back: an owner / manager /
// chain_admin vouches for it ('pos.void_sale'). It is what makes the tender count toward
// paid_total, so it is NOT open to clerks — a clerk could otherwise add a
// card tender, never present a card, confirm it themselves and complete the
// sale. Every use is audited with the confirming user.
export async function confirmCardPaymentAction(
  salePaymentId: string,
): Promise<SaleActionResult> {
  if (!salePaymentId) return { error: 'missing_id' }
  const ctx = await getCtx()
  if (!ctx) redirect('/login')

  const { data: pay } = await ctx.supabase
    .from('sale_payments')
    .select('id, sale_id, tenant_id, payment_method, card_present_status')
    .eq('id', salePaymentId)
    .is('deleted_at', null)
    .maybeSingle()
  if (!pay) return { error: 'payment_not_found' }
  if (pay.payment_method !== 'card') return { error: 'wrong_method' }

  // Guard first, admin client second.
  const { userId } = await requirePermission(pay.tenant_id, 'pos.confirm_card')

  const settled = await settleSaleCardPayment(createAdminClient(), pay.id)
  if (!settled.ok) return { error: 'generic' }
  if (settled.tenantId !== pay.tenant_id) return { error: 'generic' }

  await logAudit({
    tenantId: pay.tenant_id,
    userId,
    action: 'card_present_succeeded',
    tableName: 'sale_payments',
    recordId: pay.id,
    changes: {
      sale_id: pay.sale_id,
      via: 'manager_confirmation',
      applied: settled.applied,
      reason: settled.reason,
      amount: settled.amount,
      paid_total: settled.paidTotal,
    },
  })

  revalidatePath(`/pos/sales/${pay.sale_id}`)
  revalidatePath('/sessions')
  if (settled.reason === 'sale_not_open') return { error: 'cardSaleNotOpen' }
  return { ok: true }
}

// ── Loyalty: redeem points on an open sale ────────────────────────────────

export type RedeemPointsState = {
  error?:
    | 'missing_sale_id'
    | 'missing_points'
    | 'invalid_points'
    | 'sale_not_open'
    | 'no_customer'
    | 'loyalty_disabled'
    | 'no_balance'
    | 'insufficient_balance'
    | 'insert_failed'
    | string
  ok?: boolean
}

export async function redeemPointsOnSaleAction(
  _prev: RedeemPointsState,
  formData: FormData,
): Promise<RedeemPointsState> {
  const saleId = String(formData.get('sale_id') ?? '')
  if (!saleId) return { error: 'missing_sale_id' }

  const pointsRaw = String(formData.get('points') ?? '')
  if (!pointsRaw) return { error: 'missing_points' }
  const points = Number.parseInt(pointsRaw, 10)
  if (!Number.isFinite(points) || points <= 0) return { error: 'invalid_points' }

  const { sale, supabase, userId, tenantId } = await resolveSaleScope(saleId)
  if (sale.status !== 'open') return { error: 'sale_not_open' }
  if (!sale.customer_id) return { error: 'no_customer' }

  const admin = createAdminClient()
  const { data: settings } = await admin
    .from('settings')
    .select('loyalty_enabled, loyalty_redemption_rate')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (!settings?.loyalty_enabled) return { error: 'loyalty_disabled' }

  const rate = Number(settings.loyalty_redemption_rate)

  const { data: customer } = await admin
    .from('customers')
    .select('loyalty_points_balance')
    .eq('id', sale.customer_id)
    .maybeSingle()
  const balance = customer?.loyalty_points_balance ?? 0
  if (balance <= 0) return { error: 'no_balance' }
  if (points > balance) return { error: 'insufficient_balance' }

  const { discount, pointsConsumed } = computeRedemptionDiscount({
    points,
    rate,
    saleSubtotal: Number(sale.subtotal),
    alreadyDiscounted: Number(sale.discount_amount),
  })
  if (pointsConsumed <= 0) return { error: 'no_balance' }

  // Cents, like every other sale total (patches/0076).
  const newDiscount = r2(Number(sale.discount_amount) + discount)
  const newTotal = r2(Number(sale.subtotal) - newDiscount + Number(sale.tax_amount))

  const { error: upErr } = await supabase
    .from('sales')
    .update({
      discount_amount: newDiscount,
      total: newTotal,
      updated_by: userId,
    })
    .eq('id', sale.id)
    .eq('tenant_id', tenantId)
    .eq('status', 'open')
  if (upErr) return { error: upErr.message }

  const inserted = await recordRedemption({
    admin,
    tenantId,
    customerId: sale.customer_id,
    saleId: sale.id,
    pointsConsumed,
    performedBy: userId,
  })
  if (!inserted) return { error: 'insert_failed' }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'sales',
    recordId: sale.id,
    changes: { kind: 'loyalty_redeem', points: pointsConsumed, discount },
  })

  revalidatePath(`/pos/sales/${sale.id}`)
  return { ok: true }
}

// ── Loyalty: undo a redemption on an open sale ────────────────────────────

export type UndoRedemptionState = {
  error?: string
  ok?: boolean
}

export async function undoRedemptionAction(
  _prev: UndoRedemptionState,
  formData: FormData,
): Promise<UndoRedemptionState> {
  const saleId = String(formData.get('sale_id') ?? '')
  const eventId = String(formData.get('event_id') ?? '')
  if (!saleId || !eventId) return { error: 'validationFailed' }

  const { sale, supabase, userId, tenantId } = await resolveSaleScope(saleId)
  if (sale.status !== 'open') return { error: 'sale_not_open' }
  if (!sale.customer_id) return { error: 'no_customer' }

  const admin = createAdminClient()

  const { data: ev } = await admin
    .from('loyalty_events')
    .select('id, kind, points_delta, source_kind, source_id')
    .eq('id', eventId)
    .maybeSingle()
  if (!ev) return { error: 'event_not_found' }
  if (ev.kind !== 'redeem_pos' || ev.source_kind !== 'sale' || ev.source_id !== sale.id) {
    return { error: 'event_mismatch' }
  }

  const { data: settings } = await admin
    .from('settings')
    .select('loyalty_redemption_rate')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const rate = settings?.loyalty_redemption_rate
    ? Number(settings.loyalty_redemption_rate)
    : 100

  const pointsToRestore = Math.abs(ev.points_delta)
  const discountToRemove = r2(pointsToRestore / rate)

  const newDiscount = Math.max(0, r2(Number(sale.discount_amount) - discountToRemove))
  const newTotal = r2(Number(sale.subtotal) - newDiscount + Number(sale.tax_amount))

  const { error: upErr } = await supabase
    .from('sales')
    .update({
      discount_amount: newDiscount,
      total: newTotal,
      updated_by: userId,
    })
    .eq('id', sale.id)
    .eq('tenant_id', tenantId)
    .eq('status', 'open')
  if (upErr) return { error: upErr.message }

  await recordRedeemUndo({
    admin,
    tenantId,
    customerId: sale.customer_id,
    originalEventId: ev.id,
    saleId: sale.id,
    pointsToRestore,
    reason: 'undo_redemption',
    performedBy: userId,
  })

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'sales',
    recordId: sale.id,
    changes: {
      kind: 'loyalty_redeem_undo',
      original_event_id: ev.id,
      points: pointsToRestore,
    },
  })

  revalidatePath(`/pos/sales/${sale.id}`)
  return { ok: true }
}
