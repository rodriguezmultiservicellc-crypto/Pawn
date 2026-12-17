'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { logPlatformAudit } from '@/lib/audit'
import { setUpdatePushed } from '@/lib/help/whats-new-server'

/**
 * "Show to stores too" on Admin > Admin updates (Eddy, 2026-12-17): the
 * update also appears on every store's Help & updates → What's new, on top,
 * marked New. "Stop showing" takes it off. Superadmin only; audited.
 */
export async function setAdminUpdatePushedAction(id: string, on: boolean): Promise<{ ok: boolean }> {
  const { userId } = await requireSuperAdmin()
  if (typeof id !== 'string' || id.length > 120 || typeof on !== 'boolean') return { ok: false }
  const r = await setUpdatePushed(id, on, userId)
  if (!r.ok) return { ok: false }
  await logPlatformAudit({ userId, action: 'admin_update_push', tableName: 'platform_settings', changes: { update: id, shown_to_stores: on } })
  revalidatePath('/admin/updates')
  revalidatePath('/', 'layout')
  return { ok: true }
}
