'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { platformContactSchema, type PlatformContact } from '@/lib/platform/contact'
import { setPlatformSetting } from '@/lib/platform/settings-server'
import { removePlatformLogo, savePlatformLogo, type PlatformLogoResult } from '@/lib/platform/logo-server'
import { logPlatformAudit } from '@/lib/audit'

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

/** Admin > Contact: Sol's own logo (PNG or JPEG, up to 1 MB) for letterheads. Superadmin only. */
export async function uploadPlatformLogoAction(formData: FormData): Promise<PlatformLogoResult> {
  const { userId } = await requireSuperAdmin()
  const r = await savePlatformLogo(formData.get('logo'), userId)
  if (r.ok) {
    await logPlatformAudit({ userId, action: 'platform_logo', tableName: 'platform_settings', changes: { logo: 'uploaded' } })
    revalidatePath('/admin/contact')
  }
  return r
}

export async function removePlatformLogoAction(): Promise<PlatformLogoResult> {
  const { userId } = await requireSuperAdmin()
  const r = await removePlatformLogo(userId)
  if (r.ok) {
    await logPlatformAudit({ userId, action: 'platform_logo', tableName: 'platform_settings', changes: { logo: 'removed' } })
    revalidatePath('/admin/contact')
  }
  return r
}
