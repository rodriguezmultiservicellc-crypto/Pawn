'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import { cleanHiddenLinks } from '@/lib/nav/menu-links'

/**
 * Save which links a store's side menu hides (patches/0178, Admin > Tenants >
 * Menu). Superadmin only. The browser sends the links it UNTICKED; only keys
 * of MENU_LINKS are kept. Display only — never a permission.
 */
export type SaveMenuResult = { ok: true; hidden: string[] } | { ok: false; error: 'invalid' | 'not_found' | 'failed' }

export async function saveTenantMenuAction(tenantId: string, hiddenLinks: string[]): Promise<SaveMenuResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(tenantId).success || !Array.isArray(hiddenLinks)) return { ok: false, error: 'invalid' }
  const hidden = cleanHiddenLinks(hiddenLinks)

  const { data: before, error: readError } = await admin
    .from('tenants')
    .select('id, menu_hidden_links')
    .eq('id', tenantId)
    .maybeSingle()
  if (readError) {
    console.error('[admin.tenant-menu] read failed', readError.message)
    return { ok: false, error: 'failed' }
  }
  if (!before) return { ok: false, error: 'not_found' }

  const { data: saved, error } = await admin
    .from('tenants')
    .update({ menu_hidden_links: hidden })
    .eq('id', tenantId)
    .select('id')
  if (error || !saved?.length) {
    console.error('[admin.tenant-menu] save failed', error?.message ?? 'no row changed')
    return { ok: false, error: 'failed' }
  }

  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { menu_hidden_links: { from: before.menu_hidden_links ?? [], to: hidden } },
  })

  revalidatePath(`/admin/tenants/${tenantId}/menu`)
  // The staff sidebar is drawn by the layout of every staff page.
  revalidatePath('/', 'layout')
  return { ok: true, hidden }
}
