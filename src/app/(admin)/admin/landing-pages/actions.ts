'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { landingPageInputSchema, type LandingPageInput } from '@/lib/landing-pages/model'

/**
 * Landing pages registry (patches/0173). Superadmin only; the table has RLS
 * on with no policy, so every write is the admin client AFTER
 * requireSuperAdmin(). Platform data: not a financial record, so a typo row
 * is deleted outright.
 */

export type LandingResult = { ok: true } | { ok: false; error: 'invalid' | 'save_failed' }

const PATH = '/admin/landing-pages'

export async function saveLandingPageAction(id: string | null, input: LandingPageInput): Promise<LandingResult> {
  const { admin, userId } = await requireSuperAdmin()
  const parsed = landingPageInputSchema.safeParse(input)
  if (!parsed.success || (id !== null && !z.uuid().safeParse(id).success)) return { ok: false, error: 'invalid' }
  const row = { ...parsed.data, updated_by: userId }
  const { error } = id
    ? await admin.from('landing_pages').update(row).eq('id', id)
    : await admin.from('landing_pages').insert({ ...row, created_by: userId })
  if (error) return { ok: false, error: 'save_failed' }
  revalidatePath(PATH)
  return { ok: true }
}

export async function setLandingPageActiveAction(id: string, isActive: boolean): Promise<LandingResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: 'invalid' }
  const { error } = await admin.from('landing_pages').update({ is_active: isActive, updated_by: userId }).eq('id', id)
  if (error) return { ok: false, error: 'save_failed' }
  revalidatePath(PATH)
  return { ok: true }
}

export async function deleteLandingPageAction(id: string): Promise<LandingResult> {
  const { admin } = await requireSuperAdmin()
  if (!z.uuid().safeParse(id).success) return { ok: false, error: 'invalid' }
  const { error } = await admin.from('landing_pages').delete().eq('id', id)
  if (error) return { ok: false, error: 'save_failed' }
  revalidatePath(PATH)
  return { ok: true }
}
