'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { platformContactSchema, type PlatformContact } from '@/lib/platform/contact'
import { setPlatformSetting } from '@/lib/platform/settings-server'

/** Sol Jewelry Suite's contact (platform_settings 'contact', patches/0173). Superadmin only. */
export async function savePlatformContactAction(
  input: PlatformContact,
): Promise<{ ok: true } | { ok: false; error: 'invalid' | 'save_failed' }> {
  const { userId } = await requireSuperAdmin()
  const parsed = platformContactSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  const { ok } = await setPlatformSetting('contact', parsed.data, userId)
  if (!ok) return { ok: false, error: 'save_failed' }
  // The marketing page, /terms, /privacy and /no-tenant read it.
  revalidatePath('/', 'layout')
  return { ok: true }
}
