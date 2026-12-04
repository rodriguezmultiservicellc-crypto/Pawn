import 'server-only'

import { revalidatePath } from 'next/cache'
import { logAudit } from '@/lib/audit'
import { createAdminClient } from '@/lib/supabase/admin'
import { afterSaleCompleted, type LayawayGroupPayment } from './money'

/**
 * What follows a "Pay together" visit booked by layaway_add_payments
 * (patches/0163): for each layaway it paid off, the completion audit +
 * afterSaleCompleted; then one audit row per payment. The counter
 * (payLayawaysTogetherAction) and the card reader both end here.
 */
export async function afterLayawayGroupPayment(args: {
  tenantId: string
  userId: string
  customerId: string
  method: string
  groupId: string
  payments: LayawayGroupPayment[]
  /** Extra audit facts (card reader: payment intent). */
  extra?: Record<string, unknown>
}): Promise<void> {
  const { tenantId, userId } = args
  const done = args.payments.filter((p) => p.completed)
  if (done.length > 0) {
    const { data: lays } = await createAdminClient()
      .from('layaways')
      .select('id, sale_id, total_due')
      .eq('tenant_id', tenantId)
      .in('id', done.map((p) => p.layawayId))
    for (const l of lays ?? []) {
      const p = done.find((d) => d.layawayId === l.id)!
      await logAudit({
        tenantId,
        userId,
        action: 'layaway_complete',
        tableName: 'layaways',
        recordId: l.id,
        changes: { total_due: l.total_due, paid_total: p.paidTotal, payment_group_id: args.groupId },
      })
      await afterSaleCompleted({ tenantId, saleId: l.sale_id })
    }
  }
  for (const p of args.payments) {
    await logAudit({
      tenantId,
      userId,
      action: 'layaway_payment_add',
      tableName: 'layaway_payments',
      recordId: p.layawayId,
      changes: {
        amount: p.amount,
        payment_method: args.method,
        paid_total: p.paidTotal,
        balance_remaining: p.balance,
        completed: p.completed,
        payment_group_id: args.groupId,
        customer_id: args.customerId,
        ...(args.extra ?? {}),
      },
    })
    revalidatePath(`/pos/layaways/${p.layawayId}`)
  }
  revalidatePath('/pos/layaways')
  revalidatePath('/sessions')
}

/**
 * What follows a layaway payment booked by layaway_add_payment (patches/0076):
 * the completion audit + afterSaleCompleted when it cleared the balance, then
 * the payment's audit row. The counter (addLayawayPaymentAction) and the card
 * reader (reader-charges-server) both end here.
 */
export async function afterLayawayPayment(args: {
  tenantId: string
  userId: string
  layaway: { id: string; sale_id: string; total_due: number | string }
  amount: number
  method: string
  paidTotal: number
  balance: number
  completed: boolean
  /** Extra audit facts (card reader: payment intent, card). */
  extra?: Record<string, unknown>
}): Promise<void> {
  const { tenantId, userId, layaway } = args
  if (args.completed) {
    await logAudit({
      tenantId,
      userId,
      action: 'layaway_complete',
      tableName: 'layaways',
      recordId: layaway.id,
      changes: { total_due: layaway.total_due, paid_total: args.paidTotal },
    })
    await afterSaleCompleted({ tenantId, saleId: layaway.sale_id })
  }
  await logAudit({
    tenantId,
    userId,
    action: 'layaway_payment_add',
    tableName: 'layaway_payments',
    recordId: layaway.id,
    changes: {
      amount: args.amount,
      payment_method: args.method,
      paid_total: args.paidTotal,
      balance_remaining: args.balance,
      completed: args.completed,
      ...(args.extra ?? {}),
    },
  })
}
