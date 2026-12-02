'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { legalContentSchema, type LegalContent } from '@/lib/legal/content'
import { setPlatformSetting } from '@/lib/platform/settings-server'

/** Saves the Terms / Privacy text, both languages (platform_settings 'legal_pages', patches/0173). Superadmin only. */
export async function saveLegalPagesAction(
  input: LegalContent,
): Promise<{ ok: true } | { ok: false; error: 'invalid' | 'save_failed' }> {
  const { userId } = await requireSuperAdmin()
  const parsed = legalContentSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const { ok } = await setPlatformSetting('legal_pages', parsed.data, userId)
  if (!ok) return { ok: false, error: 'save_failed' }
  revalidatePath('/terms')
  revalidatePath('/privacy')
  revalidatePath('/admin/legal-pages')
  return { ok: true }
}
