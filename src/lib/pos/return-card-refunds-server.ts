import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { planCardRefund } from './card-refund'
import { loadRefundableCharges, runCardRefunds } from './card-refund-server'

/**
 * The card part of a return goes to Stripe at the end of the shop's day
 * (patches/0212; Eddy, 2026-12-09: "leave it to the end of the day in case we
 * need to cancel the return"). Run by the hourly cron
 * /api/cron/return-card-refunds. Each row is CLAIMED first (scheduled →
 * sending, one conditional update) so two runs never refund it twice; undo
 * refuses while a row is 'sending'.
 *
 *   sent    Stripe refunded all of it.
 *   failed  Stripe refunded part or none (`refunded`, `error`): staff give the
 *           rest back another way. Never retried by itself.
 *
 * A row left 'sending' by a run that died is marked failed after 30 minutes
 * ("check Stripe") — retrying blind could refund twice.
 */

const SYSTEM_USER = '00000000-0000-0000-0000-000000000000'

export type CardRefundRunSummary = { due: number; sent: number; failed: number; stuck: number }

export async function sendDueReturnCardRefunds(now: Date = new Date()): Promise<CardRefundRunSummary> {
  const admin = createAdminClient()
  const summary: CardRefundRunSummary = { due: 0, sent: 0, failed: 0, stuck: 0 }

  // A run that died mid-way: never refund blind again.
  const { data: stuck } = await admin
    .from('return_card_refunds')
    .update({ status: 'failed', error: 'interrupted: check the refund on Stripe before giving it back another way' })
    .eq('status', 'sending')
    // sent_at = when it was claimed, until the run writes its outcome.
    .lt('sent_at', new Date(now.getTime() - 30 * 60_000).toISOString())
    .select('id')
  summary.stuck = stuck?.length ?? 0

  const { data: due, error } = await admin
    .from('return_card_refunds')
    .select('id, tenant_id, return_id, sale_id, amount')
    .eq('status', 'scheduled')
    .lte('send_after', now.toISOString())
    .order('send_after', { ascending: true })
    .limit(100)
  if (error) throw new Error(`return card refunds: ${error.message}`)
  summary.due = due?.length ?? 0

  for (const row of due ?? []) {
    const { data: claimed } = await admin
      .from('return_card_refunds')
      .update({ status: 'sending', sent_at: new Date().toISOString() })
      .eq('id', row.id)
      .eq('status', 'scheduled')
      .select('id')
      .maybeSingle()
    if (!claimed) continue

    const amount = Number(row.amount)
    let refunded = 0
    let refundIds: string[] = []
    let failure: string | null = null
    const loaded = await loadRefundableCharges(admin, row.tenant_id, row.sale_id)
    if (!loaded.ok) {
      failure = loaded.error
    } else {
      const plan = planCardRefund(loaded.charges, amount)
      if (plan.short > 0) failure = `stripe_short: only ${(amount - plan.short).toFixed(2)} of ${amount.toFixed(2)} left on the card`
      // Refund what Stripe can; a short plan still sends its part.
      const run = await runCardRefunds({
        supabase: admin,
        tenantId: row.tenant_id,
        allocations: plan.allocations,
        charges: loaded.charges,
        keyPrefix: `return-card:${row.id}`,
      })
      refunded = run.refunded
      refundIds = run.refundIds
      if (run.failed) failure = run.failed.message
    }

    const ok = !failure && Math.round(refunded * 100) === Math.round(amount * 100)
    await admin
      .from('return_card_refunds')
      .update({
        status: ok ? 'sent' : 'failed',
        refunded,
        stripe_refund_ids: refundIds,
        error: ok ? null : (failure ?? 'refunded less than the amount').slice(0, 500),
        sent_at: new Date().toISOString(),
      })
      .eq('id', row.id)
    await logAudit({
      tenantId: row.tenant_id,
      userId: SYSTEM_USER,
      action: ok ? 'return_card_refund_sent' : 'card_refund_failed',
      tableName: 'returns',
      recordId: row.return_id,
      changes: { sale_id: row.sale_id, amount, refunded, refund_ids: refundIds, error: ok ? null : failure },
    })
    if (ok) summary.sent += 1
    else summary.failed += 1
  }
  return summary
}
