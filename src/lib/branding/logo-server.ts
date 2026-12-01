import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { LOGO_BUCKET, logoDataUri, sniffLogoType, type LogoType } from './logo'

/**
 * The shop's logo file (patches/0150), read with the service role: the
 * bucket is private and has no storage policy. Callers have already decided
 * the caller may see a document of this shop (or it is the shop's public
 * brand). Null when the shop has none or the file cannot be read — a
 * document never fails over its logo.
 */
export async function loadShopLogoBytes(tenantId: string): Promise<{ bytes: Uint8Array; type: LogoType } | null> {
  try {
    const admin = createAdminClient()
    const { data: tenant } = await admin.from('tenants').select('logo_path').eq('id', tenantId).maybeSingle()
    if (!tenant?.logo_path) return null
    const { data, error } = await admin.storage.from(LOGO_BUCKET).download(tenant.logo_path)
    if (error || !data) return null
    const bytes = new Uint8Array(await data.arrayBuffer())
    const type = sniffLogoType(bytes)
    return type ? { bytes, type } : null
  } catch (e) {
    console.error('[branding.logo] load', e instanceof Error ? e.message : e)
    return null
  }
}

/** The shop's logo as a data URI for a PDF or printed page, or null. */
export async function loadShopLogo(tenantId: string): Promise<string | null> {
  const f = await loadShopLogoBytes(tenantId)
  return f ? logoDataUri(f.bytes, f.type) : null
}

/** A logo is never printed larger than ~2 in: 600 px on its long side. */
export const LOGO_PRINT_SIDE = 600

/**
 * The logo at print size (PNG keeps a clear background; a JPEG stays a
 * JPEG). Every receipt embeds it, so a 1 MB original would make every
 * receipt a 1.3 MB page. Null when it cannot be shrunk (the caller keeps
 * the original).
 */
export async function shrinkLogo(bytes: Uint8Array, type: LogoType): Promise<Uint8Array | null> {
  try {
    const sharp = (await import('sharp')).default
    const img = sharp(bytes).resize(LOGO_PRINT_SIDE, LOGO_PRINT_SIDE, { fit: 'inside', withoutEnlargement: true })
    const out = type.mime === 'image/png'
      ? await img.png({ compressionLevel: 9, palette: false }).toBuffer()
      : await img.jpeg({ quality: 88 }).toBuffer()
    return out.length < bytes.length ? new Uint8Array(out) : null
  } catch (e) {
    console.error('[branding.logo] shrink', e instanceof Error ? e.message : e)
    return null
  }
}
