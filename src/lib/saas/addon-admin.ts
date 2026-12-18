/**
 * Admin > Websites billing (/admin/billing/websites): what the screen shows,
 * built from rows the page read. Pure, display only — every action decides
 * again on the server (addons-server.ts).
 */

import { amountToCents } from './addon-money'
import {
  ADDON_CHANNEL,
  ADDON_EXTRA_LOCATION,
  ADDON_EXTRA_USER,
  ADDON_TWO_WAY,
  ADDON_VOICE,
  ADDON_WEBSITE,
  addonEligibility,
  addonTotalCents,
  billableSites,
  planIncludesChannels,
  styleCode,
  wantedAddonItems,
  type AddonInterval,
  type AddonPriceRow,
} from './addons'

export type AdminPriceRow = AddonPriceRow & { stripe_product_id: string | null; updated_at: string | null }
export type AdminStyleRow = { slug: string; name_en: string; premium_hint: boolean; removed_at: string | null; sort: number }
/** `approval` (patches/0265): only 'approved' sites are billed or counted as live here. */
export type AdminSiteRow = { tenant_id: string; style: string; billing_suspended_at: string | null; approval: string }
export type AdminTenantRow = {
  id: string
  name: string
  dba: string | null
  website_billing_comp: boolean
  website_billing_comp_reason: string | null
  website_billing_comp_at: string | null
}
export type AdminSubRow = {
  tenant_id: string
  status: string
  billing_cycle: string | null
  stripe_subscription_id: string | null
  /** The plan's features (patches/0286: Chain includes the channels) and limits (max_users); omitted = none. */
  plan?: { features?: unknown; feature_limits?: unknown } | null
}
/** A connected sales channel (patches/0275): status anything but 'disconnected' is billed. */
export type AdminChannelRow = { tenant_id: string; status: string }
export type AdminItemRow = { tenant_id: string; code: string; quantity: number; stripe_price_id: string | null }

export type AdminPrice = {
  code: string
  /** Monthly; null = no price saved (a style: free, unless the catalog hints premium — then not offered). */
  cents: number | null
  /** Both Stripe Prices exist (or the price is 0: nothing to put on Stripe). */
  onStripe: boolean
  /** Shops whose item of this code is on an older Price (reached by "Move subscribers"). */
  olderPriceShops: number
}

export type AdminStyle = AdminPrice & {
  slug: string
  name: string
  premiumHint: boolean
  removed: boolean
  /** Shops can pick it: live, and not a hinted-premium style with no price. */
  offered: boolean
  /** Live websites on this style now (pricing it bills them from their next bill). */
  sites: number
}

export type ShopBilling =
  /** Websites are free for this store (comp). */
  | 'comp'
  /** Billed on the Sol subscription. */
  | 'billed'
  /** Trial: on the first bill after it. */
  | 'trial'
  /** past_due / unpaid / ended / none: nothing new may be added. */
  | 'refused'

export type AdminShop = {
  tenantId: string
  name: string
  /** Approved websites (the billed ones). */
  sites: number
  /** Websites waiting for Sol's approval or declined: not billed. */
  notApproved: number
  /** Connected sales channels — Shopify / WooCommerce (billed per channel). */
  channels: number
  /** Plan users (rule 76; a chain HQ counts its branches) and those above the plan. */
  users: number
  extraUsers: number
  /** Locations (rule 76; a chain HQ counts its branches) and those above the plan. */
  locations: number
  extraLocations: number
  /** Two-way texting is on (Text inbox or WhatsApp, rule 80). */
  twoWay: boolean
  /** AI phone answering is on (patches/0317). */
  voice: boolean
  suspended: number
  styles: Array<{ slug: string; count: number }>
  comp: boolean
  compReason: string | null
  compAt: string | null
  status: string | null
  interval: AddonInterval
  billing: ShopBilling
  /** What Sol bills for its websites per bill (its interval) at today's prices; null = a price Sol cannot read. */
  perBillCents: number | null
  /** What Sol last saw on Stripe differs from what it should bill (the nightly check fixes it). */
  outOfStep: boolean
  /** One of its items is on an older Price. */
  olderPrice: boolean
}

export type WebsitesAdminView = {
  website: AdminPrice
  /** The per-channel price (patches/0275). */
  channel: AdminPrice & { channels: number }
  /** The extra-user price (rule 76, patches/0291); `users` = extra users across stores. */
  extraUser: AdminPrice & { users: number }
  /** The extra-location price (rule 76, patches/0300); `locations` = extra locations across stores. */
  extraLocation: AdminPrice & { locations: number }
  /** The two-way texting price (rule 80, patches/0302); `stores` = stores with it on. */
  twoWay: AdminPrice & { stores: number }
  /** The AI phone answering price (patches/0317); `stores` = stores with it on. */
  voice: AdminPrice & { stores: number }
  styles: AdminStyle[]
  shops: AdminShop[]
  /** Items, across shops, on an older Price. */
  olderPriceItems: number
}

function priceOf(prices: readonly AdminPriceRow[], code: string): AdminPriceRow | undefined {
  return prices.find((p) => p.code === code)
}

function adminPrice(code: string, row: AdminPriceRow | undefined, items: readonly AdminItemRow[]): AdminPrice {
  const cents = row ? amountToCents(row.amount_monthly) : null
  const current = new Set([row?.stripe_price_monthly_id, row?.stripe_price_yearly_id].filter((x): x is string => !!x))
  const older = items.filter((i) => i.code === code && i.quantity > 0 && i.stripe_price_id && !current.has(i.stripe_price_id))
  return {
    code,
    cents,
    onStripe: cents === 0 || (!!row?.stripe_price_monthly_id && !!row?.stripe_price_yearly_id),
    olderPriceShops: new Set(older.map((i) => i.tenant_id)).size,
  }
}

export function buildWebsitesAdmin(input: {
  prices: readonly AdminPriceRow[]
  styles: readonly AdminStyleRow[]
  sites: readonly AdminSiteRow[]
  tenants: readonly AdminTenantRow[]
  subs: readonly AdminSubRow[]
  items: readonly AdminItemRow[]
  /** Sales channels of every store (omitted = none). */
  channels?: readonly AdminChannelRow[]
  /** Plan users per BILLING store (`planUsersByStore`); omitted = none counted. */
  planUsers?: ReadonlyMap<string, { users: number; extra: number }>
  /** Locations per BILLING store (`locationsByStore`); omitted = none counted. */
  planLocations?: ReadonlyMap<string, { locations: number; extra: number }>
  /** Stores with two-way texting on (omitted = none). */
  twoWay?: ReadonlySet<string>
  /** Stores with AI phone answering on (omitted = none). */
  voice?: ReadonlySet<string>
}): WebsitesAdminView {
  const twoWayOn = input.twoWay ?? new Set<string>()
  const voiceOn = input.voice ?? new Set<string>()
  const planUsers = input.planUsers ?? new Map<string, { users: number; extra: number }>()
  const planLocations = input.planLocations ?? new Map<string, { locations: number; extra: number }>()
  // Billing starts at approval (patches/0265): every count below is of APPROVED sites.
  const approved = billableSites(input.sites)
  const website = adminPrice(ADDON_WEBSITE, priceOf(input.prices, ADDON_WEBSITE), input.items)
  const channelsBy = new Map<string, number>()
  for (const c of input.channels ?? []) {
    if (c.status !== 'disconnected') channelsBy.set(c.tenant_id, (channelsBy.get(c.tenant_id) ?? 0) + 1)
  }
  const channel = {
    ...adminPrice(ADDON_CHANNEL, priceOf(input.prices, ADDON_CHANNEL), input.items),
    channels: [...channelsBy.values()].reduce((a, b) => a + b, 0),
  }
  const extraUser = {
    ...adminPrice(ADDON_EXTRA_USER, priceOf(input.prices, ADDON_EXTRA_USER), input.items),
    users: [...planUsers.values()].reduce((a, b) => a + b.extra, 0),
  }
  const extraLocation = {
    ...adminPrice(ADDON_EXTRA_LOCATION, priceOf(input.prices, ADDON_EXTRA_LOCATION), input.items),
    locations: [...planLocations.values()].reduce((a, b) => a + b.extra, 0),
  }

  const twoWay = {
    ...adminPrice(ADDON_TWO_WAY, priceOf(input.prices, ADDON_TWO_WAY), input.items),
    stores: input.tenants.filter((t) => twoWayOn.has(t.id)).length,
  }
  const voice = {
    ...adminPrice(ADDON_VOICE, priceOf(input.prices, ADDON_VOICE), input.items),
    stores: input.tenants.filter((t) => voiceOn.has(t.id)).length,
  }

  const styles: AdminStyle[] = [...input.styles]
    .sort((a, b) => Number(!!a.removed_at) - Number(!!b.removed_at) || a.sort - b.sort || a.slug.localeCompare(b.slug))
    .map((s) => {
      const p = adminPrice(styleCode(s.slug), priceOf(input.prices, styleCode(s.slug)), input.items)
      return {
        ...p,
        slug: s.slug,
        name: s.name_en,
        premiumHint: s.premium_hint,
        removed: !!s.removed_at,
        offered: !s.removed_at && !(s.premium_hint && p.cents === null),
        sites: approved.filter((x) => x.style === s.slug).length,
      }
    })

  const notApprovedBy = new Map<string, number>()
  for (const s of input.sites) if (s.approval !== 'approved') notApprovedBy.set(s.tenant_id, (notApprovedBy.get(s.tenant_id) ?? 0) + 1)
  const sitesBy = new Map<string, AdminSiteRow[]>()
  for (const s of approved) sitesBy.set(s.tenant_id, [...(sitesBy.get(s.tenant_id) ?? []), s])
  const subBy = new Map(input.subs.map((s) => [s.tenant_id, s]))
  const pricedIds = new Set(
    input.prices.flatMap((p) => [p.stripe_price_monthly_id, p.stripe_price_yearly_id]).filter((x): x is string => !!x),
  )

  const shops: AdminShop[] = input.tenants
    .filter(
      (t) =>
        (sitesBy.get(t.id)?.length ?? 0) > 0 ||
        (notApprovedBy.get(t.id) ?? 0) > 0 ||
        (channelsBy.get(t.id) ?? 0) > 0 ||
        (planUsers.get(t.id)?.extra ?? 0) > 0 ||
        (planLocations.get(t.id)?.extra ?? 0) > 0 ||
        twoWayOn.has(t.id) ||
        voiceOn.has(t.id) ||
        t.website_billing_comp,
    )
    .map((t) => {
      const sites = sitesBy.get(t.id) ?? []
      const sub = subBy.get(t.id)
      const interval: AddonInterval = sub?.billing_cycle === 'yearly' ? 'year' : 'month'
      const eligibility = addonEligibility(
        sub ? { status: sub.status, stripeSubscriptionId: sub.stripe_subscription_id } : null,
        t.website_billing_comp,
      )
      const billing: ShopBilling =
        eligibility.kind === 'comp' ? 'comp' : eligibility.kind === 'refused' ? 'refused' : eligibility.trial ? 'trial' : 'billed'
      let perBillCents: number | null = null
      let wanted: Map<string, number> | null = null
      try {
        const w = wantedAddonItems({
          sites,
          channels: channelsBy.get(t.id) ?? 0,
          channelsIncluded: planIncludesChannels(sub?.plan?.features),
          extraUsers: planUsers.get(t.id)?.extra ?? 0,
          extraLocations: planLocations.get(t.id)?.extra ?? 0,
          twoWay: twoWayOn.has(t.id),
          voice: voiceOn.has(t.id),
          prices: input.prices,
          interval,
          comp: t.website_billing_comp,
        })
        perBillCents = addonTotalCents(w)
        wanted = new Map(w.map((x) => [x.code, x.quantity]))
      } catch {
        perBillCents = null
      }
      const mine = input.items.filter((i) => i.tenant_id === t.id && i.quantity > 0)
      const onStripe = new Map(mine.map((i) => [i.code, i.quantity]))
      const outOfStep =
        (billing === 'billed' || billing === 'trial') &&
        wanted !== null &&
        (wanted.size !== onStripe.size || [...wanted].some(([code, q]) => onStripe.get(code) !== q))
      const counts = new Map<string, number>()
      for (const s of sites) counts.set(s.style, (counts.get(s.style) ?? 0) + 1)
      return {
        tenantId: t.id,
        name: t.dba?.trim() || t.name,
        sites: sites.length,
        notApproved: notApprovedBy.get(t.id) ?? 0,
        channels: channelsBy.get(t.id) ?? 0,
        users: planUsers.get(t.id)?.users ?? 0,
        extraUsers: planUsers.get(t.id)?.extra ?? 0,
        locations: planLocations.get(t.id)?.locations ?? 0,
        extraLocations: planLocations.get(t.id)?.extra ?? 0,
        twoWay: twoWayOn.has(t.id),
        voice: voiceOn.has(t.id),
        suspended: sites.filter((s) => s.billing_suspended_at).length,
        styles: [...counts].map(([slug, count]) => ({ slug, count })).sort((a, b) => a.slug.localeCompare(b.slug)),
        comp: t.website_billing_comp,
        compReason: t.website_billing_comp_reason,
        compAt: t.website_billing_comp_at,
        status: sub?.status ?? null,
        interval,
        billing,
        perBillCents: billing === 'comp' ? 0 : perBillCents,
        outOfStep,
        olderPrice: mine.some((i) => i.stripe_price_id && !pricedIds.has(i.stripe_price_id)),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))

  const allCurrent = new Set(pricedIds)
  return {
    website,
    channel,
    extraUser,
    extraLocation,
    twoWay,
    voice,
    styles,
    shops,
    olderPriceItems: input.items.filter((i) => i.quantity > 0 && i.stripe_price_id && !allCurrent.has(i.stripe_price_id)).length,
  }
}
