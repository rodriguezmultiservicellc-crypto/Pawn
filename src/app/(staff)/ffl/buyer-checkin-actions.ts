'use server'

import { revalidatePath } from 'next/cache'
import QRCode from 'qrcode'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { fflContext } from '@/lib/ffl/server'
import { checkinUrl, closeCheckin, createCheckin, emailCheckinLink, type EmailLinkOutcome } from '@/lib/ffl/buyer-checkin-server'

export type CreateCheckinResult =
  | { ok: true; url: string; qrSvg: string; emailed: EmailLinkOutcome | 'not_asked' }
  | { ok: false; error: 'invalid' | 'not_found' | 'failed' }

/**
 * A firearm buyer's check-in link (patches/0298): the buyer enters their own
 * identifying details before the visit, from the link by email or the QR code
 * at the counter. NOT a Form 4473 — the buyer completes and signs that in the
 * store. Permission 'pawn.firearms' + the store's firearms switch
 * (`fflContext`). A new link cancels the customer's earlier open one. The link
 * is shown once, here; only its hash is kept.
 */
export async function createBuyerCheckinAction(customerId: string, sendEmail: boolean): Promise<CreateCheckinResult> {
  const { tenantId, userId } = await fflContext()
  if (!z.uuid().safeParse(customerId).success || typeof sendEmail !== 'boolean') return { ok: false, error: 'invalid' }
  const admin = createAdminClient()
  const [{ data: customer }, { data: shop }] = await Promise.all([
    admin
      .from('customers')
      .select('id, email, language')
      .eq('tenant_id', tenantId)
      .eq('id', customerId)
      .is('deleted_at', null)
      .is('merged_into_id', null)
      .maybeSingle(),
    admin.from('tenants').select('name, dba').eq('id', tenantId).maybeSingle(),
  ])
  if (!customer || !shop) return { ok: false, error: 'not_found' }
  const language = customer.language === 'es' ? 'es' : 'en'

  const made = await createCheckin({ tenantId, customerId, language, userId })
  if (!made.ok) return { ok: false, error: 'failed' }
  const url = checkinUrl(made.token)
  if (!url) return { ok: false, error: 'failed' }

  const emailed = sendEmail
    ? await emailCheckinLink({
        tenantId,
        customerId,
        checkinId: made.id,
        token: made.token,
        language,
        shopName: shop.dba?.trim() || shop.name,
        email: customer.email?.trim() || null,
      })
    : 'not_asked'

  await logAudit({
    tenantId,
    userId,
    action: 'create',
    tableName: 'ffl_buyer_checkins',
    recordId: made.id,
    // Never the link or its code.
    changes: { customer_id: customerId, emailed },
  })
  revalidatePath(`/customers/${customerId}`)
  return { ok: true, url, qrSvg: await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }), emailed }
}

/**
 * Done with it (`closed`: the details were used at the counter) or not needed
 * (`cancelled`). Either way the buyer's answers are cleared and the link dies.
 */
export async function closeBuyerCheckinAction(checkinId: string, customerId: string, as: 'closed' | 'cancelled'): Promise<{ ok: boolean }> {
  const { tenantId, userId } = await fflContext()
  if (!z.uuid().safeParse(checkinId).success || (as !== 'closed' && as !== 'cancelled')) return { ok: false }
  const ok = await closeCheckin(tenantId, checkinId, userId, as)
  if (ok) {
    await logAudit({ tenantId, userId, action: 'update', tableName: 'ffl_buyer_checkins', recordId: checkinId, changes: { status: as } })
    revalidatePath(`/customers/${customerId}`)
  }
  return { ok }
}
