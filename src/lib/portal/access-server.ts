import 'server-only'

/**
 * Which portal features a shop has, and the shop a portal page was opened
 * for (src/lib/portal/access.ts holds the rules). Service role: read after
 * the caller's own check — or, for the public sign-in page, only the shop's
 * public facts (name, logo route, slug) ever leave here.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { activePlanFeatures } from '@/lib/saas/gates'
import { appBaseUrl } from '@/lib/store/orders'
import { portalAccess, portalLinkUrl, type PortalAccess } from './access'

/** Throws when the shop cannot be read: a portal feature is never guessed. */
export async function loadPortalAccess(tenantId: string): Promise<PortalAccess> {
  const { data, error } = await createAdminClient()
    .from('tenants')
    .select('website_billing_comp')
    .eq('id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`portal_access: ${error.message}`)
  if (!data) return { link: false, ownDomain: false }
  const features = data.website_billing_comp ? [] : await activePlanFeatures(tenantId)
  return portalAccess({ comp: data.website_billing_comp === true, features })
}

export type PortalShop = {
  tenantId: string
  slug: string
  name: string
  /** The public logo route (rule 41), absolute; null = no logo. */
  logoUrl: string | null
}

type ShopRow = { id: string; name: string; dba: string | null; public_slug: string | null; logo_url: string | null }

function shopOf(t: ShopRow): PortalShop | null {
  if (!t.public_slug) return null
  const logo = t.logo_url ? (t.logo_url.startsWith('/') ? `${appBaseUrl()}${t.logo_url}` : t.logo_url) : null
  return { tenantId: t.id, slug: t.public_slug, name: t.dba?.trim() || t.name, logoUrl: logo }
}

/**
 * The shop a /portal/login?shop=<slug> link names — only an active shop
 * whose plan has the portal link. Anything else = null (the plain sign-in
 * page). A failed read is null too: the page then shows the plain sign-in,
 * which signs nobody into the wrong shop.
 */
export async function portalShopBySlug(slug: string): Promise<PortalShop | null> {
  const { data, error } = await createAdminClient()
    .from('tenants')
    .select('id, name, dba, public_slug, logo_url')
    .eq('public_slug', slug)
    .eq('is_active', true)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) {
    console.error('[portal.shop] by slug', error.message)
    return null
  }
  if (!data) return null
  const access = await loadPortalAccess(data.id).catch(() => null)
  return access?.link ? shopOf(data) : null
}

/** The shop's public face for the portal chrome (name + logo), or null. */
export async function portalShopById(tenantId: string): Promise<PortalShop | null> {
  const { data, error } = await createAdminClient()
    .from('tenants')
    .select('id, name, dba, public_slug, logo_url')
    .eq('id', tenantId)
    .maybeSingle()
  if (error || !data) return null
  return shopOf(data)
}

/**
 * GET /shop.portal (Storefront API): `{ url }` while the shop's plan has the
 * portal link, else null. Never anything about a customer.
 */
export async function portalLinkForShop(tenantId: string, slug: string | null): Promise<{ url: string } | null> {
  if (!slug) return null
  const access = await loadPortalAccess(tenantId)
  if (!access.link) return null
  return { url: portalLinkUrl({ appBase: appBaseUrl(), slug }) }
}
