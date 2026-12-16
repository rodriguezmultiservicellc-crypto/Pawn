'use server'

import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { layawayPayTogetherSchema, type LayawayPayTogetherInput } from '@/lib/validations/pos'
import { layawayAddPayments, layawayAddPaymentsTenders, posErrorKey } from '@/lib/pos/money'
import { planTenders, splitLinesAt } from '@/lib/pos/tenders'
import { afterLayawayGroupPayment } from '@/lib/pos/layaway-payment-after'
import { startTicketReaderCharge, type StartTicketReaderResult } from '@/lib/pos/reader-charges-server'
import { r2 } from '@/lib/pos/cart'
import { createAdminClient } from '@/lib/supabase/admin'
import type { PaymentMethod } from '@/types/database-aliases'
import { cardIdGate, recordCardIdCheck } from '@/lib/pos/card-id-server'
import { cardPartOf } from '@/lib/pos/card-id'

export type PayTogetherResult =
  | {
      ok: true
      groupId: string
      payments: Array<{ layawayId: string; amount: number; balance: number; completed: boolean }>
      /** Split with the reader (patches/0197): what each layaway still gets on the card reader. */
      rest?: Array<{ layaway_id: string; amount: number }>
      /** Cash handed back. */
      change?: number
    }
  | { ok: false; error: string }

/**
 * Layaways → select several of one customer → "Pay selected": one tender,
 * an amount per layaway, all in one transaction (layaway_add_payments,
 * patches/0163). Same roles as a single layaway payment. A layaway paid off
 * here completes its sale like any other final payment.
 */
export async function payLayawaysTogetherAction(
  input: LayawayPayTogetherInput,
  /** Several tenders (patches/0197): tendersJson() of the screen; the reader may take the rest. */
  split?: { tenders: string; restOnReader: boolean },
): Promise<PayTogetherResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId } = await requirePermission(tenantId, 'pos.sell')

  const parsed = layawayPayTogetherSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'validationFailed' }
  const v = parsed.data

  if (split) {
    // Planned against the visit's total again; the tenders are spread over
    // the layaways by the database (layaway_add_payments_tenders).
    const total = r2(v.lines.reduce((s, l) => s + r2(l.amount), 0))
    const planned = planTenders(split.tenders, total)
    if (!planned.ok) return { ok: false, error: planned.error }
    if (planned.plan.remaining > 0 && !split.restOnReader) return { ok: false, error: 'balanceRemaining' }
    // ID for card payments (patches/0284): the card part + the reader's share,
    // before anything is booked (the reader checks its share again).
    const machineCard = cardPartOf(planned.plan.lines)
    const idGate = await cardIdGate({ tenantId, userId, kind: 'layaway', customerId: v.customer_id, cardAmount: machineCard + planned.plan.remaining })
    if (!idGate.ok) return { ok: false, error: idGate.error }
    const { booked, rest } = splitLinesAt(
      v.lines.map((l) => ({ layaway_id: l.layaway_id, amount: r2(l.amount) })),
      planned.plan.paid,
    )
    const paidSplit = await layawayAddPaymentsTenders({
      tenantId,
      userId,
      customerId: v.customer_id,
      lines: booked.map((l) => ({ layawayId: l.layaway_id, amount: l.amount })),
      tenders: planned.plan.lines,
      notes: v.notes ?? null,
    })
    if (!paidSplit.ok) return { ok: false, error: posErrorKey(paidSplit.error) }
    if (machineCard > 0) {
      await recordCardIdCheck({ tenantId, userId, pass: idGate.pass, recordId: null, paymentRef: `layaway_payment_group:${paidSplit.data.groupId}` })
    }
    await afterLayawayGroupPayment({
      tenantId,
      userId,
      customerId: v.customer_id,
      method: 'split',
      groupId: paidSplit.data.groupId,
      payments: paidSplit.data.payments,
      extra: {
        tenders: planned.plan.lines.map((l) => ({ method: l.method, amount: l.amount, type_id: l.type_id, reference: l.reference })),
        ...(rest.length ? { rest_on_reader: rest } : {}),
      },
    })
    return {
      ok: true,
      groupId: paidSplit.data.groupId,
      payments: paidSplit.data.payments.map((p) => ({ layawayId: p.layawayId, amount: p.amount, balance: p.balance, completed: p.completed })),
      rest,
      change: planned.plan.change,
    }
  }

  // ID for card payments (patches/0284): a card on the card machine.
  const idGate =
    v.payment_method === 'card'
      ? await cardIdGate({ tenantId, userId, kind: 'layaway', customerId: v.customer_id, cardAmount: r2(v.lines.reduce((s, l) => s + r2(l.amount), 0)) })
      : ({ ok: true, pass: null } as const)
  if (!idGate.ok) return { ok: false, error: idGate.error }

  const paid = await layawayAddPayments({
    tenantId,
    userId,
    customerId: v.customer_id,
    method: v.payment_method as PaymentMethod,
    lines: v.lines.map((l) => ({ layawayId: l.layaway_id, amount: l.amount })),
    notes: v.notes ?? null,
  })
  if (!paid.ok) return { ok: false, error: posErrorKey(paid.error) }
  await recordCardIdCheck({ tenantId, userId, pass: idGate.pass, recordId: null, paymentRef: `layaway_payment_group:${paid.data.groupId}` })

  await afterLayawayGroupPayment({
    tenantId,
    userId,
    customerId: v.customer_id,
    method: v.payment_method,
    groupId: paid.data.groupId,
    payments: paid.data.payments,
  })

  return {
    ok: true,
    groupId: paid.data.groupId,
    payments: paid.data.payments.map((p) => ({ layawayId: p.layawayId, amount: p.amount, balance: p.balance, completed: p.completed })),
  }
}

/**
 * The same visit, charged on the shop's card reader as ONE card charge
 * (patches/0185). Checked first — every layaway this customer's, active, and
 * no amount over its balance — then sent. Nothing is booked until the card is
 * approved; then reader-charges-server books the whole visit through
 * layaway_add_payments, like the counter.
 */
export async function startPayTogetherOnReaderAction(input: LayawayPayTogetherInput): Promise<StartTicketReaderResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId } = await requirePermission(tenantId, 'pos.sell')

  const parsed = layawayPayTogetherSchema.safeParse({ ...input, payment_method: 'card' })
  if (!parsed.success) return { ok: false, error: 'validationFailed' }
  const v = parsed.data

  const { data: lays, error } = await createAdminClient()
    .from('layaways')
    .select('id, customer_id, status, balance_remaining')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .in('id', v.lines.map((l) => l.layaway_id))
  if (error) return { ok: false, error: 'generic' }
  for (const l of v.lines) {
    const lay = (lays ?? []).find((x) => x.id === l.layaway_id)
    if (!lay || lay.customer_id !== v.customer_id) return { ok: false, error: 'layawayNotThisCustomer' }
    if (lay.status !== 'active') return { ok: false, error: 'layawayNotActive' }
    if (r2(l.amount) > r2(Number(lay.balance_remaining))) return { ok: false, error: 'paymentExceedsBalance' }
  }

  const total = r2(v.lines.reduce((s, l) => s + r2(l.amount), 0))
  return startTicketReaderCharge({
    tenantId,
    userId,
    kind: 'layaway_group_payment',
    customerId: v.customer_id,
    amount: total,
    request: { lines: v.lines.map((l) => ({ layaway_id: l.layaway_id, amount: r2(l.amount) })), notes: v.notes ?? null },
    description: `Layaway payments (${v.lines.length})`,
    cardId: { kind: 'layaway', customerId: v.customer_id },
  })
}
