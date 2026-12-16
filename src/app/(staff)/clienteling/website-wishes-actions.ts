'use server'

/**
 * Website wishes waiting for staff (patches/0277): put one on a customer, or
 * dismiss it. The Sales CRM switch + 'clienteling.use' (clientelingScope).
 * Both go through the database's own functions — never a direct write.
 */

import { revalidatePath } from 'next/cache'
import { clientelingScope } from '@/lib/clienteling/followup-writes'
import { logAudit } from '@/lib/audit'
import { markHeartsSeen } from '@/lib/clienteling/website-wishes-server'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PATH = '/clienteling/website-wishes'

export type WaitingWishResult =
  | { ok: true }
  | { ok: false; error: 'off' | 'not_found' | 'closed' | 'bad_customer' | 'failed' }

export async function linkWaitingWishAction(leadId: string, customerId: string): Promise<WaitingWishResult> {
  const s = await clientelingScope()
  if (!s.ok) return { ok: false, error: 'off' }
  if (!UUID_RE.test(leadId) || !UUID_RE.test(customerId)) return { ok: false, error: 'not_found' }
  const { data, error } = await s.admin.rpc('storefront_wish_lead_link', {
    p_tenant_id: s.tenantId,
    p_lead_id: leadId,
    p_customer_id: customerId,
    p_actor: s.userId,
  })
  if (error) {
    console.error('[website-wishes] link', error.message)
    return { ok: false, error: 'failed' }
  }
  if (data !== 'ok') return { ok: false, error: data === 'closed' || data === 'bad_customer' ? data : 'not_found' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'website_wish_link',
    tableName: 'storefront_wish_leads',
    recordId: leadId,
    changes: { customer_id: customerId },
  })
  revalidatePath(PATH)
  revalidatePath(`/customers/${customerId}/sales-crm`)
  return { ok: true }
}

export async function dismissWaitingWishAction(leadId: string): Promise<WaitingWishResult> {
  const s = await clientelingScope()
  if (!s.ok) return { ok: false, error: 'off' }
  if (!UUID_RE.test(leadId)) return { ok: false, error: 'not_found' }
  const { data, error } = await s.admin.rpc('storefront_wish_lead_dismiss', {
    p_tenant_id: s.tenantId,
    p_lead_id: leadId,
    p_actor: s.userId,
  })
  if (error) {
    console.error('[website-wishes] dismiss', error.message)
    return { ok: false, error: 'failed' }
  }
  if (data !== 'ok') return { ok: false, error: data === 'closed' ? 'closed' : 'not_found' }
  await logAudit({
    tenantId: s.tenantId,
    userId: s.userId,
    action: 'website_wish_dismiss',
    tableName: 'storefront_wish_leads',
    recordId: leadId,
    changes: {},
  })
  revalidatePath(PATH)
  return { ok: true }
}

/** "Got it" on the "saved a piece" banner (patches/0281): the person's own row. */
export async function markHeartsSeenAction(): Promise<{ ok: boolean }> {
  const s = await clientelingScope()
  if (!s.ok) return { ok: false }
  return { ok: await markHeartsSeen(s.tenantId, s.userId) }
}
