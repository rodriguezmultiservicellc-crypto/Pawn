'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { kapsoConfigured } from '@/lib/whatsapp/kapso-client'
import {
  disconnectWhatsapp,
  loadWhatsappConnection,
  refreshTemplates,
  setWhatsappFirst,
  startConnection,
} from '@/lib/whatsapp/connection-server'
import { changeTwoWayWithBilling } from '@/lib/saas/two-way-server'
import type { BillingRefusal } from '@/lib/saas/addons-server'

/**
 * Settings → Communications → WhatsApp (rule 80, patches/0302). OWNER /
 * chain_admin only, not a permission key: it connects the store's own
 * WhatsApp account and starts a monthly charge (like the logins on this page).
 * Connecting is finished at /api/whatsapp/connected (where billing is decided);
 * disconnecting ends the two-way texting add-on unless the Text inbox keeps it.
 */

export type WhatsappActionResult =
  | { ok: true; url?: string }
  | { ok: false; error: 'not_set_up' | 'not_connected' | 'failed' | BillingRefusal }

async function ownerContext() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireOwner(ctx.tenantId)
  return { tenantId: ctx.tenantId, userId }
}

/** A setup link for the owner to open (Facebook login with the store's own Meta account). */
export async function startWhatsappAction(lang: string): Promise<WhatsappActionResult> {
  const { tenantId, userId } = await ownerContext()
  if (!kapsoConfigured()) return { ok: false, error: 'not_set_up' }
  const { data: tenant } = await createAdminClient().from('tenants').select('name, dba').eq('id', tenantId).maybeSingle()
  try {
    const url = await startConnection(tenantId, tenant?.dba?.trim() || tenant?.name || 'Store', lang === 'es' ? 'es' : 'en')
    await logAudit({ tenantId, userId, action: 'whatsapp_connect_started', tableName: 'whatsapp_connections', recordId: tenantId, changes: {} })
    return { ok: true, url }
  } catch (e) {
    console.error('[whatsapp] start', tenantId, e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
}

/** Ask Meta again for each template's approval (and submit any missing). */
export async function refreshWhatsappAction(): Promise<WhatsappActionResult> {
  const { tenantId } = await ownerContext()
  try {
    const conn = await loadWhatsappConnection(tenantId)
    if (conn?.status !== 'connected') return { ok: false, error: 'not_connected' }
    await refreshTemplates(conn)
  } catch (e) {
    console.error('[whatsapp] refresh', tenantId, e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
  revalidatePath('/settings/communications')
  return { ok: true }
}

/** Sol stops sending and reading WhatsApp for the store. Never refused by billing. */
export async function disconnectWhatsappAction(): Promise<WhatsappActionResult> {
  const { tenantId, userId } = await ownerContext()
  const res = await changeTwoWayWithBilling<WhatsappActionResult>({
    tenantId,
    actorId: userId,
    reason: 'whatsapp_disconnect',
    change: { whatsappConnected: false },
    write: async () => {
      try {
        await disconnectWhatsapp(tenantId)
      } catch (e) {
        console.error('[whatsapp] disconnect', tenantId, e instanceof Error ? e.message : e)
        return { ok: false, error: 'failed' }
      }
      await logAudit({ tenantId, userId, action: 'whatsapp_disconnected', tableName: 'whatsapp_connections', recordId: tenantId, changes: {} })
      return { ok: true }
    },
  })
  revalidatePath('/settings/communications')
  return res
}

/** Customers who prefer texts get WhatsApp first (a text when WhatsApp cannot reach them). */
export async function setWhatsappFirstAction(on: boolean): Promise<WhatsappActionResult> {
  const { tenantId, userId } = await ownerContext()
  if (typeof on !== 'boolean') return { ok: false, error: 'failed' }
  try {
    await setWhatsappFirst(tenantId, on)
  } catch (e) {
    console.error('[whatsapp] first', tenantId, e instanceof Error ? e.message : e)
    return { ok: false, error: 'failed' }
  }
  await logAudit({ tenantId, userId, action: 'update', tableName: 'whatsapp_connections', recordId: tenantId, changes: { whatsapp_first: on } })
  revalidatePath('/settings/communications')
  return { ok: true }
}
