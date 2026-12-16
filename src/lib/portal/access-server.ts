import 'server-only'

/**
 * Which portal features a shop has, the shop a portal page was opened for,
 * and the shop's own portal address (src/lib/portal/access.ts and
 * ./own-domain.ts hold the rules). Service role: read after the caller's own
 * check — or, for the public sign-in page, only the shop's public facts
 * (name, logo route, slug, which host is its portal) ever leave here.
 */

import { headers } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { activePlanFeatures } from '@/lib/saas/gates'
import { appBaseUrl } from '@/lib/store/orders'
import { normalizeHost } from '@/lib/store/custom-domain'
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

async function activeShopBySlug(slug: string): Promise<ShopRow | null> {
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
  return data
}

/**
 * The shop a /portal/login?shop=<slug> link names — only an active shop
 * whose plan has the portal link. Anything else = null (the plain sign-in
 * page). A failed read is null too: the page then shows the plain sign-in,
 * which signs nobody into the wrong shop.
 */
export async function portalShopBySlug(slug: string): Promise<PortalShop | null> {
  const row = await activeShopBySlug(slug)
  if (!row) return null
  const access = await loadPortalAccess(row.id).catch(() => null)
  return access?.link ? shopOf(row) : null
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
 * The slug of the shop whose own portal address this host is (pending or
 * live, while the shop still has the feature — the view decides), or null.
 */
export async function portalSlugForHostServer(host: string): Promise<string | null> {
  if (!host) return null
  const { data, error } = await createAdminClient().from('public_portal_hosts').select('slug').eq('host', host).maybeSingle()
  if (error) {
    console.error('[portal.domain] host lookup', error.message)
    return null
  }
  return data?.slug ?? null
}

/** This request's host, lowercase without port ('' outside a request) — the
 *  Host header, as the proxy reads it. */
export async function requestHost(): Promise<string> {
  try {
    const h = await headers()
    return normalizeHost(h.get('host'))
  } catch {
    return ''
  }
}

/**
 * The shop a portal request is for: on a shop's own portal address, THAT
 * shop — always, whatever ?shop= says; else the ?shop=<slug> link's shop.
 * `onOwnHost` tells the callers that the host itself decided.
 */
export async function portalShopForRequest(slugParam: string | null): Promise<{ shop: PortalShop | null; onOwnHost: boolean }> {
  const host = await requestHost()
  const hostSlug = host ? await portalSlugForHostServer(host) : null
  if (hostSlug) {
    const row = await activeShopBySlug(hostSlug)
    return { shop: row ? shopOf(row) : null, onOwnHost: true }
  }
  return { shop: slugParam ? await portalShopBySlug(slugParam) : null, onOwnHost: false }
}

/**
 * The shop's own portal host while it is LIVE and the shop still has the
 * feature (public_portal_hosts lists it), else null. A failed read is null:
 * links then use Sol's own portal address, which always works.
 */
export async function livePortalHost(tenantId: string): Promise<string | null> {
  const admin = createAdminClient()
  const { data, error } = await admin.from('portal_domains').select('host, status').eq('tenant_id', tenantId).maybeSingle()
  if (error || !data || data.status !== 'live') return null
  const { data: listed, error: vErr } = await admin.from('public_portal_hosts').select('host').eq('host', data.host).maybeSingle()
  if (vErr || !listed) return null
  return data.host
}

/**
 * The origin a portal payment returns to: the shop's own portal address
 * when THIS request came in on it (the customer's session is that host's),
 * else undefined = Sol's app.
 */
export async function portalReturnBase(tenantId: string): Promise<string | undefined> {
  const host = await requestHost()
  if (!host) return undefined
  const live = await livePortalHost(tenantId)
  return live && live === host ? `https://${host}` : undefined
}

/**
 * Where the shop's customers sign in: `origin` = its own portal address
 * (https://account.example.com) while live, else Sol's app; `signInUrl` = the
 * sign-in page there (Sol's opened for the shop when its plan has the link).
 * Every portal email (invite, sign-in link) builds its link from this.
 */
export async function portalAddressFor(
  tenantId: string,
): Promise<{ origin: string; signInUrl: string; ownHost: boolean; bridgePath: string }> {
  const bridge = '/api/portal/sign-in-bridge'
  const host = await livePortalHost(tenantId)
  // On the own address the host names the shop: the bridge needs no ?shop=.
  if (host) return { origin: `https://${host}`, signInUrl: `https://${host}/portal/login`, ownHost: true, bridgePath: bridge }
  const base = appBaseUrl()
  const [access, shop] = await Promise.all([loadPortalAccess(tenantId).catch(() => null), portalShopById(tenantId)])
  const linked = !!(access?.link && shop)
  return {
    origin: base,
    signInUrl: linked && shop ? portalLinkUrl({ appBase: base, slug: shop.slug }) : `${base}/portal/login`,
    ownHost: false,
    // With the portal link the bridge looks the customer up AT this shop.
    bridgePath: linked && shop ? `${bridge}?shop=${encodeURIComponent(shop.slug)}` : bridge,
  }
}

/**
 * GET /shop.portal (Storefront API): `{ url }` while the shop's plan has the
 * portal link — its own address once live — else null. Never anything about
 * a customer.
 */
export async function portalLinkForShop(tenantId: string, slug: string | null): Promise<{ url: string } | null> {
  if (!slug) return null
  const access = await loadPortalAccess(tenantId)
  if (!access.link) return null
  const ownHost = access.ownDomain ? await livePortalHost(tenantId) : null
  return { url: portalLinkUrl({ appBase: appBaseUrl(), slug, ownHost }) }
}
