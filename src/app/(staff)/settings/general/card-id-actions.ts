'use server'

import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { toCents } from '@/lib/pos/card-id'

/**
 * Settings > General: "ID for card payments" (patches/0284). Owner /
 * chain_admin — a store policy, not a permission key (rule 56), like "Voids
 * need a reason". settings is written with the service role after the check.
 * Empty = off. The database CHECK refuses what this refuses too.
 */
export async function saveCardIdLimitsAction(input: {
  idAmount: string
  detailsAmount: string
}): Promise<{ ok: true } | { ok: false; error: 'invalid' | 'details_below' | 'generic' }> {
  const ctx = await getCtx()
  if (!ctx?.tenantId) return { ok: false, error: 'generic' }
  const { userId } = await requireRoleInTenant(ctx.tenantId, ['owner', 'chain_admin'])

  const read = (s: string): number | null | 'bad' => {
    const text = String(s ?? '').trim().replace(/[$,\s]/g, '')
    if (text === '') return null
    if (!/^\d+(\.\d{1,2})?$/.test(text)) return 'bad'
    const c = toCents(text)
    return c > 0 && c <= 100_000_000 ? c : 'bad'
  }
  const id = read(input.idAmount)
  const details = read(input.detailsAmount)
  if (id === 'bad' || details === 'bad') return { ok: false, error: 'invalid' }
  if (details != null && (id == null || details < id)) return { ok: false, error: 'details_below' }

  const values = {
    card_id_min_amount: id == null ? null : id / 100,
    card_details_min_amount: details == null ? null : details / 100,
  }
  const { error } = await createAdminClient().from('settings').update(values).eq('tenant_id', ctx.tenantId)
  if (error) {
    console.error('[card-id] settings', error.message)
    return { ok: false, error: 'generic' }
  }
  await logAudit({
    tenantId: ctx.tenantId,
    userId,
    action: 'update',
    tableName: 'settings',
    recordId: ctx.tenantId,
    changes: values,
  })
  revalidatePath('/settings/general')
  return { ok: true }
}
