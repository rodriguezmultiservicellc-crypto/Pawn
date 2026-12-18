'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { adjustCredit, saveCreditSettings, type AdjustError, type SaveSettingsError } from '@/lib/campaigns/credit-server'

/** Admin > Text credit (patches/0310). Superadmin only. */

const UUID = /^[0-9a-f-]{36}$/i

export async function saveTextCreditSettingsAction(rate: string, low: string, reserve: string): Promise<{ ok: true } | { ok: false; error: SaveSettingsError }> {
  const { userId } = await requireSuperAdmin()
  const r = await saveCreditSettings(userId, rate, low, reserve)
  if (r.ok) revalidatePath('/admin/text-credit')
  return r
}

export async function adjustTextCreditAction(tenantId: string, amount: string, note: string): Promise<{ ok: true } | { ok: false; error: AdjustError }> {
  const { userId } = await requireSuperAdmin()
  if (!UUID.test(tenantId)) return { ok: false, error: 'failed' }
  const r = await adjustCredit(tenantId, userId, amount, note)
  if (r.ok) revalidatePath('/admin/text-credit')
  return r
}
