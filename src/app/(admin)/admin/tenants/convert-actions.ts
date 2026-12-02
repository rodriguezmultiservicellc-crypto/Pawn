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

/**
 * Copy setup from a sister branch (rule 51, patches/0176): rates, tax lines,
 * layaway terms, tag layouts, categories, templates, settings… — ONE
 * database function (tenant_copy_setup). Both stores must be branches of
 * the same chain. Superadmin only.
 */
export type CopySetupResult =
  | { ok: true; counts: Record<string, number> }
  | { ok: false; error: 'invalid' | 'not_same_chain' | 'failed' }

export async function copySetupAction(fromId: string, toId: string): Promise<CopySetupResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(fromId).success || !z.uuid().safeParse(toId).success || fromId === toId) {
    return { ok: false, error: 'invalid' }
  }
  const { data, error } = await admin.rpc('tenant_copy_setup', { p_from: fromId, p_to: toId, p_actor: userId })
  if (error || !data) {
    return { ok: false, error: (error?.message ?? '').includes('copy_setup_not_same_chain') ? 'not_same_chain' : 'failed' }
  }
  revalidatePath('/admin/tenants')
  return { ok: true, counts: data as Record<string, number> }
}
