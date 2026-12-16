/**
 * A shop's website as Sol knows it (patches/0253): its hosts and its order /
 * product page templates; the return URL check; the links Sol builds to the
 * site. Pure.
 *
 * The database checks the same with storefront_hosts_ok() and
 * storefront_template_ok() — change both. This side is stricter (no port,
 * no user info) and answers which field is wrong.
 */

import { cleanDomainInput, isAppHost } from '@/lib/store/custom-domain'

export const TOKEN_PLACEHOLDER = '{token}'
export const SKU_PLACEHOLDER = '{sku}'
export const SITE_NAME_MAX = 80
export const SITE_HOSTS_MAX = 5
export const TEMPLATE_MAX = 300

/**
 * Every address is OPTIONAL (patches/0270; Eddy, 2026-12-16): a website added
 * with its name only gets them from the website itself (PUT /site) once it
 * has its token. No hosts = no order page (it must be on one of them).
 */
export type SiteInput = {
  name: string
  hosts: string[]
  orderPageTemplate: string | null
  productPageTemplate: string | null
}

export type SiteError = 'name_required' | 'bad_hosts' | 'app_host' | 'bad_order_template' | 'bad_product_template'

/** As typed on Settings: hosts one per line or comma-separated. */
export type SiteForm = { name: string; hosts: string; orderPageTemplate: string; productPageTemplate: string }

function occurrences(s: string, part: string): number {
  return s.split(part).length - 1
}

/**
 * `raw` is https, on one of `hosts` (no port, no user info), has no `#`, has
 * `placeholder` exactly once and is at most 300 characters. Returns it
 * trimmed, or null.
 */
export function checkTemplate(raw: string, hosts: readonly string[], placeholder: string): string | null {
  const s = raw.trim()
  if (!s || s.length > TEMPLATE_MAX || s.includes('#') || occurrences(s, placeholder) !== 1) return null
  if (!/^https:\/\/[a-z0-9.-]+\//i.test(s)) return null
  let u: URL
  try {
    u = new URL(s)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
  if (!hosts.includes(u.hostname.toLowerCase())) return null
  // The host as typed must be lowercase, as the database compares it.
  if (!s.startsWith(`https://${u.hostname.toLowerCase()}/`)) return null
  return s
}

/** A site's addresses: what Settings' boxes and PUT /api/storefront/v1/site both save (T-3). */
export type SiteAddresses = Omit<SiteInput, 'name'>
export type SiteAddressError = Exclude<SiteError, 'name_required'>
export type SiteEnv = { appUrl?: string; baseDomain?: string }

/**
 * THE rule for a site's hosts + page templates (the DB CHECKs
 * storefront_hosts_ok / storefront_template_ok mirror it). Hosts already
 * split; everything is optional — an empty list / a blank template is none —
 * and whatever IS typed must follow the rules (a page on one of the hosts).
 */
export function cleanSiteAddresses(
  raw: { hosts: readonly string[]; orderPageTemplate: string | null; productPageTemplate: string | null },
  env: SiteEnv,
): { ok: true; value: SiteAddresses } | { ok: false; error: SiteAddressError } {
  const hosts: string[] = []
  for (const h of raw.hosts.map((x) => x.trim()).filter(Boolean)) {
    const clean = cleanDomainInput(h)
    if (!clean) return { ok: false, error: 'bad_hosts' }
    if (!hosts.includes(clean)) hosts.push(clean)
  }
  if (hosts.length > SITE_HOSTS_MAX) return { ok: false, error: 'bad_hosts' }
  if (hosts.some((h) => isAppHost(h, env))) return { ok: false, error: 'app_host' }

  let order: string | null = null
  if (raw.orderPageTemplate?.trim()) {
    order = checkTemplate(raw.orderPageTemplate, hosts, TOKEN_PLACEHOLDER)
    if (!order) return { ok: false, error: 'bad_order_template' }
  }
  let product: string | null = null
  if (raw.productPageTemplate?.trim()) {
    product = checkTemplate(raw.productPageTemplate, hosts, SKU_PLACEHOLDER)
    if (!product) return { ok: false, error: 'bad_product_template' }
  }
  return { ok: true, value: { hosts, orderPageTemplate: order, productPageTemplate: product } }
}

/** The field of PUT /site a refused address names (the API's `field`). */
export function siteAddressField(e: SiteAddressError): 'hosts' | 'order_page' | 'product_page' {
  if (e === 'bad_order_template') return 'order_page'
  if (e === 'bad_product_template') return 'product_page'
  return 'hosts'
}

export function cleanSiteInput(
  raw: SiteForm,
  env: SiteEnv,
): { ok: true; value: SiteInput } | { ok: false; error: SiteError } {
  const name = raw.name.trim()
  if (!name || name.length > SITE_NAME_MAX) return { ok: false, error: 'name_required' }
  const addresses = cleanSiteAddresses(
    {
      hosts: raw.hosts.split(/[\s,]+/),
      orderPageTemplate: raw.orderPageTemplate,
      productPageTemplate: raw.productPageTemplate,
    },
    env,
  )
  if (!addresses.ok) return addresses
  return { ok: true, value: { name, ...addresses.value } }
}

/**
 * The name a new website gets without typing (Eddy, 2026-12-16: "shouldn't it
 * get it from the company info"): the shop's own name (dba, else name), with
 * " 2", " 3"… when a live website of the store already has it (case and
 * spaces ignored), cut to fit SITE_NAME_MAX. Used by the add form and by
 * "Create my website".
 */
export function defaultSiteName(shop: { dba?: string | null; name?: string | null }, taken: readonly string[]): string {
  const base = ((shop.dba ?? '').trim() || (shop.name ?? '').trim() || 'Website').replace(/\s+/g, ' ')
  const used = new Set(taken.map((n) => n.trim().replace(/\s+/g, ' ').toLowerCase()))
  const fit = (suffix: string) => base.slice(0, SITE_NAME_MAX - suffix.length).trimEnd() + suffix
  if (!used.has(fit('').toLowerCase())) return fit('')
  for (let i = 2; ; i++) {
    const n = fit(` ${i}`)
    if (!used.has(n.toLowerCase())) return n
  }
}

/** POST /checkout's return_url: the site's template for this order, or null (bad_return_url). */
export function checkReturnUrl(raw: string, hosts: readonly string[]): string | null {
  return checkTemplate(raw, hosts, TOKEN_PLACEHOLDER)
}

export function fillToken(template: string, token: string): string {
  return template.replace(TOKEN_PLACEHOLDER, encodeURIComponent(token))
}

/** Where Stripe sends the shopper back: the site's order page, paid=1 or cancelled=1. */
export function returnUrls(filled: string): { success: string; cancel: string } {
  const add = (key: string) => {
    const u = new URL(filled)
    u.searchParams.set(key, '1')
    return u.toString()
  }
  return { success: add('paid'), cancel: add('cancelled') }
}

export function productPageUrl(template: string, sku: string): string {
  return template.replace(SKU_PLACEHOLDER, encodeURIComponent(sku))
}

/**
 * The link in an order's emails and texts (contract decision 1): the site's
 * order page while the order's site is live, else Sol's own order page,
 * which works for every order.
 */
export function orderLinkFor(args: { solLink: string; siteTemplate: string | null; token: string }): string {
  return args.siteTemplate ? fillToken(args.siteTemplate, args.token) : args.solLink
}

/**
 * A website reads and cancels ONLY its own orders: one of Sol's store, a live
 * sale or another site of the shop is not found (404) for it.
 */
export function isSiteOrder(order: { siteId: string | null } | null, siteId: string): boolean {
  return !!order && order.siteId !== null && order.siteId === siteId
}

/**
 * POST /orders/{token}/cancel takes a CARD order only (contract section 4):
 * a Zelle the shopper may already have sent cannot be taken back, so its
 * pieces stay held until the shop records it or the hold runs out. Sol's own
 * order page keeps its cancel as it was (cancelPendingByToken).
 * null = go on to cancelPendingByToken.
 */
export function siteCancelRefusal(
  order: { siteId: string | null; paymentChoice: 'zelle' | null } | null,
  siteId: string,
): 'not_found' | 'not_pending' | null {
  if (!isSiteOrder(order, siteId)) return 'not_found'
  if (order!.paymentChoice === 'zelle') return 'not_pending'
  return null
}
