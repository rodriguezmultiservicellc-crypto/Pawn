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
