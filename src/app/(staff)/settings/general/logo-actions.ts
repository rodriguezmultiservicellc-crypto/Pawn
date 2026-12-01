'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireRoleInTenant } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { LOGO_BUCKET, LOGO_MAX_BYTES, logoPath, logoPublicUrl, sniffLogoType } from '@/lib/branding/logo'
import { shrinkLogo } from '@/lib/branding/logo-server'

/** Who sets the shop's logo: the same people who edit its name (General). */
const LOGO_ROLES = ['owner', 'chain_admin'] as const

export type LogoActionResult = { ok: true; logoUrl: string | null } | { ok: false; error: 'no_file' | 'too_large' | 'bad_type' | 'failed' }

/**
 * Settings → General: upload the shop's logo (patches/0150). PNG or JPEG,
 * up to 1 MB, checked by its bytes, shrunk to print size (600 px). Stored in the private brand-assets
 * bucket with the service role, after the role check (rule 10); the old
 * file is removed.
 */
export async function uploadLogoAction(formData: FormData): Promise<LogoActionResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId } = await requireRoleInTenant(tenantId, [...LOGO_ROLES])

  const file = formData.get('logo')
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: 'no_file' }
  if (file.size > LOGO_MAX_BYTES) return { ok: false, error: 'too_large' }
  const original = new Uint8Array(await file.arrayBuffer())
  const type = sniffLogoType(original)
  if (!type) return { ok: false, error: 'bad_type' }
  // Print size: every receipt embeds it (see shrinkLogo).
  const bytes = (await shrinkLogo(original, type)) ?? original

  const admin = createAdminClient()
  const { data: before } = await admin.from('tenants').select('logo_path').eq('id', tenantId).maybeSingle()
  const path = logoPath(tenantId, crypto.randomUUID(), type)
  const { error: upErr } = await admin.storage.from(LOGO_BUCKET).upload(path, bytes, { contentType: type.mime, upsert: false })
  if (upErr) {
    console.error('[settings.logo] upload', upErr.message)
    return { ok: false, error: 'failed' }
  }
  const logoUrl = logoPublicUrl(tenantId, Date.now())
  const { error } = await admin.from('tenants').update({ logo_path: path, logo_url: logoUrl }).eq('id', tenantId)
  if (error) {
    await admin.storage.from(LOGO_BUCKET).remove([path])
    console.error('[settings.logo] save', error.message)
    return { ok: false, error: 'failed' }
  }
  if (before?.logo_path && before.logo_path !== path) await admin.storage.from(LOGO_BUCKET).remove([before.logo_path])

  await logAudit({
    tenantId, userId, action: 'update', tableName: 'tenants', recordId: tenantId,
    changes: { logo: 'uploaded', bytes: bytes.length, type: type.mime },
  })
  revalidatePath('/settings/general')
  revalidatePath('/', 'layout')
  return { ok: true, logoUrl }
}

/** Settings → General: take the logo off (documents print without one). */
export async function removeLogoAction(): Promise<LogoActionResult> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId
  const { userId } = await requireRoleInTenant(tenantId, [...LOGO_ROLES])

  const admin = createAdminClient()
  const { data: before } = await admin.from('tenants').select('logo_path').eq('id', tenantId).maybeSingle()
  const { error } = await admin.from('tenants').update({ logo_path: null, logo_url: null }).eq('id', tenantId)
  if (error) return { ok: false, error: 'failed' }
  if (before?.logo_path) await admin.storage.from(LOGO_BUCKET).remove([before.logo_path])

  await logAudit({ tenantId, userId, action: 'update', tableName: 'tenants', recordId: tenantId, changes: { logo: 'removed' } })
  revalidatePath('/settings/general')
  revalidatePath('/', 'layout')
  return { ok: true, logoUrl: null }
}
