'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { platformContactSchema, withAddressText, type PlatformContact } from '@/lib/platform/contact'
import { setPlatformSetting } from '@/lib/platform/settings-server'
import { removePlatformLogo, savePlatformLogo, type PlatformLogoResult } from '@/lib/platform/logo-server'
import { logPlatformAudit } from '@/lib/audit'
import { newContactKey } from '@/lib/platform/contact-api'

/** Sol Jewelry Suite's contact (platform_settings 'contact', patches/0173). Superadmin only. */
export async function savePlatformContactAction(
  input: PlatformContact,
): Promise<{ ok: true } | { ok: false; error: 'invalid' | 'save_failed' }> {
  const { userId } = await requireSuperAdmin()
  const parsed = platformContactSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'invalid' }
  // `address` is never typed: it is the parts on one line (footers, letterheads).
  const { ok } = await setPlatformSetting('contact', withAddressText(parsed.data), userId)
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

/**
 * Admin > Contact: the key Sol's marketing websites (Tocoloro) use to read
 * this contact (GET /api/tocoloro/v1/contact). Making one REPLACES the
 * earlier one at once. The key is returned ONCE; only its SHA-256 and last
 * four characters are stored. Superadmin only, audited (never the key).
 */
export async function makeContactApiKeyAction(): Promise<{ ok: true; key: string } | { ok: false }> {
  const { userId } = await requireSuperAdmin()
  const made = newContactKey()
  const saved = await setPlatformSetting('contact_api', { hash: made.hash, hint: made.hint, created_at: new Date().toISOString() }, userId)
  if (!saved.ok) return { ok: false }
  await logPlatformAudit({ userId, action: 'platform_contact_key', tableName: 'platform_settings', changes: { key: 'made', hint: made.hint } })
  revalidatePath('/admin/contact')
  return { ok: true, key: made.key }
}

/** Turn the key off: the websites get 401 until a new one is made and set on their side. */
export async function revokeContactApiKeyAction(): Promise<{ ok: boolean }> {
  const { userId } = await requireSuperAdmin()
  const saved = await setPlatformSetting('contact_api', { hash: null, hint: null, created_at: null }, userId)
  if (!saved.ok) return { ok: false }
  await logPlatformAudit({ userId, action: 'platform_contact_key', tableName: 'platform_settings', changes: { key: 'revoked' } })
  revalidatePath('/admin/contact')
  return { ok: true }
}
