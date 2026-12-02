import 'server-only'

import { logAudit } from '@/lib/audit'
import { afterSaleCompleted } from './money'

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
