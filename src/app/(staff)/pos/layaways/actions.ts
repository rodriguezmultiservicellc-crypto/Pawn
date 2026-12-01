'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { layawayPayTogetherSchema, type LayawayPayTogetherInput } from '@/lib/validations/pos'
import { logAudit } from '@/lib/audit'
import { afterSaleCompleted, layawayAddPayments, posErrorKey } from '@/lib/pos/money'
import type { PaymentMethod } from '@/types/database-aliases'

export type PayTogetherResult =
  | { ok: true; groupId: string; payments: Array<{ layawayId: string; amount: number; balance: number; completed: boolean }> }
  | { ok: false; error: string }

const STAFF_ROLES = ['owner', 'manager', 'pawn_clerk', 'chain_admin'] as const

/**
 * Layaways → select several of one customer → "Pay selected": one tender,
 * an amount per layaway, all in one transaction (layaway_add_payments,
 * patches/0163). Same roles as a single layaway payment. A layaway paid off
 * here completes its sale like any other final payment.
 */
export async function payLayawaysTogetherAction(input: LayawayPayTogetherInput): Promise<PayTogetherResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId } = await requireRoleInTenant(tenantId, STAFF_ROLES)

  const parsed = layawayPayTogetherSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'validationFailed' }
  const v = parsed.data

  const paid = await layawayAddPayments({
    tenantId,
    userId,
    customerId: v.customer_id,
    method: v.payment_method as PaymentMethod,
    lines: v.lines.map((l) => ({ layawayId: l.layaway_id, amount: l.amount })),
    notes: v.notes ?? null,
  })
  if (!paid.ok) return { ok: false, error: posErrorKey(paid.error) }

  // Sale ids of the layaways this paid off, for what follows a completed sale.
  const done = paid.data.payments.filter((p) => p.completed)
  if (done.length > 0) {
    const { data: lays } = await ctx.supabase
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
        changes: { total_due: l.total_due, paid_total: p.paidTotal, payment_group_id: paid.data.groupId },
      })
      await afterSaleCompleted({ tenantId, saleId: l.sale_id })
    }
  }

  for (const p of paid.data.payments) {
    await logAudit({
      tenantId,
      userId,
      action: 'layaway_payment_add',
      tableName: 'layaway_payments',
      recordId: p.layawayId,
      changes: {
        amount: p.amount,
        payment_method: v.payment_method,
        paid_total: p.paidTotal,
        balance_remaining: p.balance,
        completed: p.completed,
        payment_group_id: paid.data.groupId,
        customer_id: v.customer_id,
      },
    })
    revalidatePath(`/pos/layaways/${p.layawayId}`)
  }
  revalidatePath('/pos/layaways')
  revalidatePath('/pos')

  return {
    ok: true,
    groupId: paid.data.groupId,
    payments: paid.data.payments.map((p) => ({ layawayId: p.layawayId, amount: p.amount, balance: p.balance, completed: p.completed })),
  }
}
