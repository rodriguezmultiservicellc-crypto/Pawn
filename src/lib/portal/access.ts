/**
 * The customer portal from the shop's website (Eddy, 2026-12-16; plan
 * docs/superpowers/plans/2026-12-16-portal-on-website.md). Pure — tested.
 *
 * The portal's private data (tickets, IDs, balances, repairs, layaways) NEVER
 * goes to a website: the website only LINKS to Sol's portal.
 *   - Basic: nothing for the website.
 *   - Pro (`portal_link`): a "My account" link to Sol's portal, branded for
 *     the shop — /portal/login?shop=<slug>.
 *   - Chain (`portal_own_domain`): the portal on the shop's own address
 *     (account.<their domain>), served by Sol.
 *   - A shop whose websites are complimentary (tenants.website_billing_comp,
 *     rule 70 — Eddy's Jewelers) gets both, whatever its plan.
 */

export const PORTAL_LINK_FEATURE = 'portal_link'
export const PORTAL_OWN_DOMAIN_FEATURE = 'portal_own_domain'

export type PortalAccess = {
  /** The website may link to Sol's portal, branded for the shop. */
  link: boolean
  /** The portal may run on the shop's own address. */
  ownDomain: boolean
}

export function portalAccess(input: { comp: boolean; features: readonly string[] }): PortalAccess {
  if (input.comp) return { link: true, ownDomain: true }
  const ownDomain = input.features.includes(PORTAL_OWN_DOMAIN_FEATURE)
  // The own address IS a link to the portal: a plan with it links too.
  return { link: ownDomain || input.features.includes(PORTAL_LINK_FEATURE), ownDomain }
}

/** The portal's sign-in page on Sol, opened for one shop. */
export function portalLoginPath(slug: string): string {
  return `/portal/login?shop=${encodeURIComponent(slug)}`
}

/**
 * Where a website's "My account" button goes: the shop's own portal address
 * while it is live (phase P2), else Sol's portal opened for the shop.
 */
export function portalLinkUrl(input: { appBase: string; slug: string; ownHost?: string | null }): string {
  if (input.ownHost) return `https://${input.ownHost}/portal/login`
  return `${input.appBase.replace(/\/+$/, '')}${portalLoginPath(input.slug)}`
}

/** A slug as /s/<slug> and the shop's settings write it — anything else is ignored. */
export function cleanShopParam(raw: string | string[] | null | undefined): string | null {
  const v = Array.isArray(raw) ? raw[0] : raw
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase()
  return /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/.test(s) ? s : null
}
