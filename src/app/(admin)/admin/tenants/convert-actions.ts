'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'

/**
 * Turn a single store into a chain (rule 51, patches/0175). Superadmin only;
 * the whole change is ONE database function (tenant_convert_to_chain): a new
 * HQ, the store moved under it untouched, its owners made chain_admin there.
 */
export type ConvertResult = { ok: true; hqId: string } | { ok: false; error: 'invalid' | 'not_standalone' | 'inactive' | 'failed' }

export async function convertToChainAction(shopId: string, hqName: string): Promise<ConvertResult> {
  const { admin, userId } = await requireSuperAdmin()
  const name = (hqName ?? '').trim()
  if (!z.uuid().safeParse(shopId).success || name.length < 1 || name.length > 120) return { ok: false, error: 'invalid' }
  const { data, error } = await admin.rpc('tenant_convert_to_chain', { p_shop_id: shopId, p_hq_name: name, p_actor: userId })
  if (error || !data) {
    const msg = error?.message ?? ''
    if (msg.includes('shop_not_standalone')) return { ok: false, error: 'not_standalone' }
    if (msg.includes('shop_inactive')) return { ok: false, error: 'inactive' }
    return { ok: false, error: 'failed' }
  }
  revalidatePath('/admin/tenants')
  revalidatePath('/', 'layout')
  return { ok: true, hqId: data as string }
}
