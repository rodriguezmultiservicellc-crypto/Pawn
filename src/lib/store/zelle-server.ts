import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { afterSaleCompleted } from '@/lib/pos/money'
import { sendOrderMessage } from './orders'

/**
 * "Zelle received" (patches/0170, 0172) — the one way the app books a Zelle
 * for an online order, website or live: online_order_zelle_received writes
 * the sale through online_order_settle (tender 'transfer', note "Zelle
 * <ref>", not drawer cash); then the same follow-up as the card webhook:
 * completion hooks + the order-confirmed message. Callers check the role.
 */

export const ZELLE_RECEIVED_ERRORS = [
  'order_not_pending',
  'buyer_info_missing',
  'checkout_in_progress',
  'item_unavailable',
] as const
export type ZelleReceivedError = (typeof ZELLE_RECEIVED_ERRORS)[number] | 'generic'

export async function recordZelleReceived(args: {
  tenantId: string
  userId: string
  orderId: string
  reference: string
}): Promise<{ ok: true } | { ok: false; error: ZelleReceivedError }> {
  const ref = args.reference.trim().slice(0, 80)
  const { data, error } = await createAdminClient().rpc('online_order_zelle_received', {
    p_tenant_id: args.tenantId,
    p_user_id: args.userId,
    p_order_id: args.orderId,
    p_reference: ref,
  })
  const row = data?.[0]
  if (error || !row) {
    const m = error?.message ?? ''
    return { ok: false, error: ZELLE_RECEIVED_ERRORS.find((k) => m.includes(k)) ?? 'generic' }
  }
  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'online_order_paid',
    tableName: 'online_orders',
    recordId: args.orderId,
    changes: { via: 'zelle', reference: ref || null, sale_id: row.o_sale_id, total: row.o_total },
  })
  await afterSaleCompleted({ tenantId: args.tenantId, saleId: row.o_sale_id })
  await sendOrderMessage({ tenantId: args.tenantId, orderId: args.orderId, kind: 'online_order_confirmed' })
  return { ok: true }
}
