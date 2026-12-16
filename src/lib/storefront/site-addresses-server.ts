import 'server-only'

/**
 * A website's addresses — its hosts, order page and product page (patches/0253;
 * T-3, 2026-12-16): the ONE place that saves them. Two doors use it:
 * Settings → Online store → Websites (the owner edits a site) and
 * PUT /api/storefront/v1/site (the website itself, on its own token's site).
 * Both check the input with cleanSiteAddresses (src/lib/storefront/sites.ts);
 * the database checks it again (storefront_hosts_ok / storefront_template_ok).
 *
 * What follows a change needs nothing here: order messages read
 * order_page_template (siteOrderTemplate), the Google feed and the canonical
 * links read product_page_template (siteLinks, NULL = Sol's own pages), and
 * POST /checkout's return_url is checked against the hosts — all at the
 * moment they run.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { STOREFRONT_ERRORS, errorBody } from './errors'
import { cleanSiteAddresses, siteAddressField, type SiteAddresses, type SiteEnv } from './sites'

/** The running deployment's view of "Sol itself" for cleanSiteAddresses (Settings uses the same). */
export function siteEnv(): SiteEnv {
  return { appUrl: process.env.NEXT_PUBLIC_APP_URL, baseDomain: process.env.NEXT_PUBLIC_BASE_DOMAIN }
}

type AddressRow = { hosts: string[] | null; order_page_template: string | null; product_page_template: string | null }

function addressesOf(row: AddressRow): SiteAddresses {
  return {
    hosts: row.hosts ?? [],
    orderPageTemplate: row.order_page_template,
    productPageTemplate: row.product_page_template,
  }
}

export function sameAddresses(a: SiteAddresses, b: SiteAddresses): boolean {
  return (
    a.orderPageTemplate === b.orderPageTemplate &&
    a.productPageTemplate === b.productPageTemplate &&
    a.hosts.length === b.hosts.length &&
    a.hosts.every((h, i) => h === b.hosts[i])
  )
}

/**
 * Save the (already cleaned) addresses — and the name, when Settings sends
 * one — on a live site of this shop. The lists are REPLACED. Returns what
 * was on file before. Saving the same addresses (and no name) writes nothing.
 */
export async function saveSiteAddresses(args: {
  tenantId: string
  siteId: string
  value: SiteAddresses
  name?: string
}): Promise<
  { ok: true; previous: SiteAddresses; changed: boolean } | { ok: false; error: 'not_found' | 'generic' }
> {
  const admin = createAdminClient()
  const { data: site, error: rErr } = await admin
    .from('storefront_sites')
    .select('hosts, order_page_template, product_page_template')
    .eq('id', args.siteId)
    .eq('tenant_id', args.tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (rErr) {
    console.error('[storefront.site] read', rErr.message)
    return { ok: false, error: 'generic' }
  }
  if (!site) return { ok: false, error: 'not_found' }
  const previous = addressesOf(site)
  if (args.name === undefined && sameAddresses(previous, args.value)) return { ok: true, previous, changed: false }
  const { data, error } = await admin
    .from('storefront_sites')
    .update({
      ...(args.name !== undefined ? { name: args.name } : {}),
      hosts: args.value.hosts,
      order_page_template: args.value.orderPageTemplate,
      product_page_template: args.value.productPageTemplate,
    })
    .eq('id', args.siteId)
    .eq('tenant_id', args.tenantId)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle()
  if (error) {
    console.error('[storefront.site] save', error.message)
    return { ok: false, error: 'generic' }
  }
  if (!data) return { ok: false, error: 'not_found' }
  return { ok: true, previous, changed: true }
}

// ---------------------------------------------------------------------------
// The website's own door (PUT /api/storefront/v1/site, T-3). The site is
// ALWAYS the token's; the audit row says `by: 'site'` and the token.

type SiteCaller = { tenantId: string; siteId: string; tokenId: string }
export type SiteApiResult = { status: number; body: unknown }

/** The API's shape of a site's addresses (GET /shop.site and PUT /site answer). */
export function apiAddresses(v: SiteAddresses) {
  return { hosts: v.hosts, order_page: v.orderPageTemplate, product_page: v.productPageTemplate }
}

export async function registerSiteAddresses(
  caller: SiteCaller,
  raw: { hosts: string[]; order_page: string; product_page: string | null },
): Promise<SiteApiResult> {
  const clean = cleanSiteAddresses(
    { hosts: raw.hosts, orderPageTemplate: raw.order_page, productPageTemplate: raw.product_page },
    siteEnv(),
  )
  if (!clean.ok) {
    return { status: STOREFRONT_ERRORS.bad_site, body: errorBody('bad_site', { field: siteAddressField(clean.error) }) }
  }
  const r = await saveSiteAddresses({ tenantId: caller.tenantId, siteId: caller.siteId, value: clean.value })
  if (!r.ok) {
    if (r.error === 'not_found') return { status: STOREFRONT_ERRORS.unauthorized, body: errorBody('unauthorized') }
    throw new Error('storefront site: addresses not saved')
  }
  if (r.changed) {
    await logAudit({
      tenantId: caller.tenantId,
      userId: null,
      action: 'storefront_site_registered',
      tableName: 'storefront_sites',
      recordId: caller.siteId,
      changes: { by: 'site', token_id: caller.tokenId, old: apiAddresses(r.previous), new: apiAddresses(clean.value) },
    })
  }
  return { status: 200, body: { ...apiAddresses(clean.value), changed: r.changed } }
}
