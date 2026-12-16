'use server'

/**
 * Online orders → Needs attention (patches/0275): a channel order that was
 * paid on Shopify / WooCommerce but made no sale here. "Try again" runs the
 * SAME booking as the webhook (channel_order_retry → channel_order_try_book);
 * "Mark handled" closes it with what was done (refunded on the channel, rung
 * by hand). Permission 'pos.sell' — the online orders queue's own.
 */

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type ChannelOrderActionResult =
  | { ok: true; status: string; reason: string | null }
  | { ok: false; error: 'order_not_waiting' | 'note_required' | 'generic' }

async function guard() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requirePermission(ctx.tenantId, 'pos.sell')
  return { tenantId: ctx.tenantId, userId }
}

function errorOf(msg: string): 'order_not_waiting' | 'note_required' | 'generic' {
  if (msg.includes('order_not_waiting')) return 'order_not_waiting'
  if (msg.includes('note_required')) return 'note_required'
  return 'generic'
}

export async function retryChannelOrderAction(orderId: string): Promise<ChannelOrderActionResult> {
  const g = await guard()
  if (typeof orderId !== 'string' || !UUID.test(orderId)) return { ok: false, error: 'generic' }
  const { data, error } = await createAdminClient().rpc('channel_order_retry', { p_tenant_id: g.tenantId, p_order_id: orderId })
  if (error) {
    const e = errorOf(error.message)
    if (e === 'generic') console.error('[channels.retry]', g.tenantId, error.message)
    return { ok: false, error: e }
  }
  const r = data?.[0]
  await logAudit({
    tenantId: g.tenantId,
    userId: g.userId,
    action: 'channel_order_retry',
    tableName: 'channel_orders',
    recordId: orderId,
    changes: { status: r?.o_status ?? null, sale_id: r?.o_sale_id ?? null, reason: r?.o_reason ?? null },
  })
  revalidatePath('/pos/online-orders')
  return { ok: true, status: r?.o_status ?? 'needs_attention', reason: r?.o_reason ?? null }
}

export async function resolveChannelOrderAction(orderId: string, note: string): Promise<ChannelOrderActionResult> {
  const g = await guard()
  if (typeof orderId !== 'string' || !UUID.test(orderId)) return { ok: false, error: 'generic' }
  const text = typeof note === 'string' ? note.trim() : ''
  if (!text || text.length > 500) return { ok: false, error: 'note_required' }
  const { error } = await createAdminClient().rpc('channel_order_resolve', {
    p_tenant_id: g.tenantId,
    p_order_id: orderId,
    p_user_id: g.userId,
    p_note: text,
  })
  if (error) {
    const e = errorOf(error.message)
    if (e === 'generic') console.error('[channels.resolve]', g.tenantId, error.message)
    return { ok: false, error: e }
  }
  await logAudit({
    tenantId: g.tenantId,
    userId: g.userId,
    action: 'channel_order_resolve',
    tableName: 'channel_orders',
    recordId: orderId,
    changes: { note: text },
  })
  revalidatePath('/pos/online-orders')
  return { ok: true, status: 'ignored', reason: null }
}
