import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import type { EmailBrand } from './brand-shell'

/**
 * What a shop's emails wear (./brand-shell.ts), read from what the shop
 * already keeps: its name / DBA, logo, address and phone (Settings >
 * General), its accent colour (Settings > Online store) and its own website
 * (a verified custom domain, else its public page). Nothing new to fill in.
 *
 * Null when the shop could not be read — the email then goes out plain, as
 * it always did. An email never fails over its look.
 */
export async function loadEmailBrand(tenantId: string): Promise<EmailBrand | null> {
  try {
    const admin = createAdminClient()
    const [{ data: tenant }, { data: settings }] = await Promise.all([
      admin
        .from('tenants')
        .select(
          'name, dba, logo_url, address, city, state, zip, phone, custom_domain, custom_domain_verified_at, public_slug, public_landing_enabled, public_catalog_enabled',
        )
        .eq('id', tenantId)
        .maybeSingle(),
      admin.from('settings').select('store_accent_color').eq('tenant_id', tenantId).maybeSingle(),
    ])
    if (!tenant) return null

    // Only a public https address is worth putting in an email: a mail
    // program cannot load a logo from localhost.
    const app = (process.env.NEXT_PUBLIC_APP_URL ?? '').trim().replace(/\/+$/, '')
    const appUrl = /^https:\/\//i.test(app) ? app : null

    const logoUrl = !tenant.logo_url
      ? null
      : /^https:\/\//i.test(tenant.logo_url)
        ? tenant.logo_url
        : appUrl && tenant.logo_url.startsWith('/')
          ? `${appUrl}${tenant.logo_url}`
          : null

    const siteUrl =
      tenant.custom_domain && tenant.custom_domain_verified_at
        ? `https://${tenant.custom_domain}`
        : appUrl && tenant.public_slug && (tenant.public_landing_enabled || tenant.public_catalog_enabled)
          ? `${appUrl}/s/${tenant.public_slug}`
          : null

    const cityLine = [tenant.city, [tenant.state, tenant.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    const addressLine = [tenant.address, cityLine].filter(Boolean).join(', ') || null

    return {
      shopName: (tenant.dba || tenant.name || '').trim(),
      logoUrl,
      accentColor: settings?.store_accent_color ?? null,
      addressLine,
      phone: tenant.phone ?? null,
      siteUrl,
    }
  } catch (e) {
    console.error('[email.brand] load', e instanceof Error ? e.message : e)
    return null
  }
}
