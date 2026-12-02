'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { announcementInputSchema, type AnnouncementInput } from '@/lib/announcements/model'

/**
 * Announcements (patches/0173). Superadmin only; RLS on with no policy, so
 * the admin client AFTER requireSuperAdmin(). Deleting one removes its read
 * marks with it (ON DELETE CASCADE); to stop showing it but keep it, switch
 * it off or let it end.
 */

export type AnnouncementResult =
  | { ok: true }
  | { ok: false; error: 'invalid' | 'module' | 'shops' | 'save_failed' }

const PATH = '/admin/announcements'

function refresh() {
  revalidatePath(PATH)
  // Staff see it in the shell of every page.
  revalidatePath('/', 'layout')
}

export async function saveAnnouncementAction(id: string | null, input: AnnouncementInput): Promise<AnnouncementResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (id !== null && !z.uuid().safeParse(id).success) return { ok: false, error: 'invalid' }
  const parsed = announcementInputSchema.safeParse(input)
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message
    return { ok: false, error: msg === 'module' || msg === 'shops' ? msg : 'invalid' }
  }
  const row = { ...parsed.data, updated_by: userId }
  const { error } = id
    ? await admin.from('announcements').update(row).eq('id', id)
    : await admin.from('announcements').insert({ ...row, created_by: userId })
  if (error) return { ok: false, error: 'save_failed' }
  refresh()
  return { ok: true }
}

export async function deleteAnnouncementAction(id: string): Promise<AnnouncementResult> {
  const { admin } = await requireSuperAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: 'invalid' }
  const { error } = await admin.from('announcements').delete().eq('id', id)
  if (error) return { ok: false, error: 'save_failed' }
  refresh()
  return { ok: true }
}
