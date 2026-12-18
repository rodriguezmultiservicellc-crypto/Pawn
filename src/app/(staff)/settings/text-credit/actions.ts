'use server'

import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { saveLowLine, startTopup } from '@/lib/campaigns/credit-server'
import { cleanTopup } from '@/lib/campaigns/model'

/** Settings → Text credit (patches/0310). Permission 'customers.text_credit'. */

async function tenant(): Promise<{ tenantId: string; userId: string }> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) throw new Error('no_tenant')
  const { userId } = await requirePermission(ctx.tenantId, 'customers.text_credit')
  return { tenantId: ctx.tenantId, userId }
}

export type TopupActionResult = { ok: true; url: string } | { ok: false; error: 'amount' | 'not_set_up' | 'failed' }

/** Opens Stripe Checkout for this many whole dollars of credit; the page sends the person there. */
export async function buyCreditAction(rawAmount: string): Promise<TopupActionResult> {
  const { tenantId, userId } = await tenant()
  const dollars = cleanTopup(rawAmount)
  if (dollars == null) return { ok: false, error: 'amount' }
  return startTopup(tenantId, userId, dollars)
}

export async function saveLowLineAction(raw: string): Promise<{ ok: true } | { ok: false; error: 'bad_low' | 'failed' }> {
  const { tenantId, userId } = await tenant()
  const r = await saveLowLine(tenantId, userId, raw)
  if (r.ok) revalidatePath('/settings/text-credit')
  return r
}
