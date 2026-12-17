import 'server-only'

/**
 * Sol Jewelry Suite's OWN logo (Admin > Contact; Eddy, 2026-12-17) — for the
 * letterhead of what Sol prints and sends (CRM letters first). PNG or JPEG,
 * up to 1 MB, checked by its bytes and shrunk to print size, kept in the
 * PRIVATE brand-assets bucket under `platform/` (service role only), its path
 * in platform_settings 'logo'. Documents embed it as a data URI
 * (`loadPlatformLogo`); the bucket is never public. Same rules and helpers as
 * a shop's logo (src/lib/branding/logo.ts, rule 41).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { LOGO_BUCKET, LOGO_MAX_BYTES, logoDataUri, sniffLogoType } from '@/lib/branding/logo'
import { shrinkLogo } from '@/lib/branding/logo-server'
import { getPlatformSetting, setPlatformSetting } from './settings-server'

const FOLDER = 'platform'

function storedPath(value: unknown): string | null {
  const p = (value as { path?: unknown } | null)?.path
  return typeof p === 'string' && p.startsWith(`${FOLDER}/logo-`) && p.length <= 200 ? p : null
}

/** Sol's logo as a data URI for a printed page, or null (none, or unreadable — a document never fails over it). */
export async function loadPlatformLogo(): Promise<string | null> {
  try {
    const path = storedPath((await getPlatformSetting('logo')).value)
    if (!path) return null
    const { data, error } = await createAdminClient().storage.from(LOGO_BUCKET).download(path)
    if (error || !data) return null
    const bytes = new Uint8Array(await data.arrayBuffer())
    const type = sniffLogoType(bytes)
    return type ? logoDataUri(bytes, type) : null
  } catch (e) {
    console.error('[platform.logo] load', e instanceof Error ? e.message : e)
    return null
  }
}

export type PlatformLogoResult = { ok: true } | { ok: false; error: 'no_file' | 'too_large' | 'bad_type' | 'failed' }

/** Save a new logo (call AFTER requireSuperAdmin). The old file is removed. */
export async function savePlatformLogo(file: unknown, userId: string): Promise<PlatformLogoResult> {
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: 'no_file' }
  if (file.size > LOGO_MAX_BYTES) return { ok: false, error: 'too_large' }
  const original = new Uint8Array(await file.arrayBuffer())
  const type = sniffLogoType(original)
  if (!type) return { ok: false, error: 'bad_type' }
  const bytes = (await shrinkLogo(original, type)) ?? original

  const admin = createAdminClient()
  const before = storedPath((await getPlatformSetting('logo')).value)
  const path = `${FOLDER}/logo-${crypto.randomUUID()}.${type.ext}`
  const { error: upErr } = await admin.storage.from(LOGO_BUCKET).upload(path, bytes, { contentType: type.mime, upsert: false })
  if (upErr) {
    console.error('[platform.logo] upload', upErr.message)
    return { ok: false, error: 'failed' }
  }
  const saved = await setPlatformSetting('logo', { path }, userId)
  if (!saved.ok) {
    await admin.storage.from(LOGO_BUCKET).remove([path])
    return { ok: false, error: 'failed' }
  }
  if (before && before !== path) await admin.storage.from(LOGO_BUCKET).remove([before])
  return { ok: true }
}

/** Take the logo off (documents print with the company name alone). */
export async function removePlatformLogo(userId: string): Promise<PlatformLogoResult> {
  const before = storedPath((await getPlatformSetting('logo')).value)
  const saved = await setPlatformSetting('logo', { path: null }, userId)
  if (!saved.ok) return { ok: false, error: 'failed' }
  if (before) await createAdminClient().storage.from(LOGO_BUCKET).remove([before])
  return { ok: true }
}
