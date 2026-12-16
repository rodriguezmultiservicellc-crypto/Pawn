/**
 * What Settings → Websites says about the Sol bill (patches/0257). Pure —
 * display only: the server decides again (`changeSitesWithBilling`).
 *
 * Prices are per bill: monthly, or 12 × on a yearly plan. Nothing is charged
 * at once (no proration): what is added starts on the next bill (the first
 * bill after a trial); what is removed is gone from the next bill.
 */

import { centsForInterval } from '@/lib/saas/addon-money'
import type { StyleOption } from './styles'

export type WebsiteBillingView = {
  status: 'comp' | 'billable' | 'refused'
  trial: boolean
  interval: 'month' | 'year'
  /** One website's price per bill; null = websites are not billed. */
  websiteCents: number | null
}

/** A style's price per bill; 0 when it is not premium. */
export function stylePriceCents(o: Pick<StyleOption, 'premium' | 'priceMonthlyCents'> | undefined, interval: 'month' | 'year'): number {
  return o?.premium && o.priceMonthlyCents ? centsForInterval(o.priceMonthlyCents, interval) : 0
}

export type StyleBadge = { kind: 'price'; cents: number } | { kind: 'included' } | null

/** The badge on a style card: "+$X/month" for a premium style, "Included" for a complimentary shop, none for a free style. */
export function styleBadge(o: StyleOption, view: WebsiteBillingView): StyleBadge {
  if (!o.premium) return null
  if (view.status === 'comp') return { kind: 'included' }
  return { kind: 'price', cents: stylePriceCents(o, view.interval) }
}

export type CostNote =
  | { kind: 'none' }
  | { kind: 'included' }
  /** Adds `cents` per bill, from the next bill (after the trial when `trial`). */
  | { kind: 'adds'; cents: number; trial: boolean }
  /** `cents` per bill comes off, from the next bill. */
  | { kind: 'removes'; cents: number }
  /** Would bill more, and the shop's Sol subscription does not allow adding. */
  | { kind: 'blocked'; cents: number }

/** Adding a website on `style`: the website's own price + the style's. */
export function newSiteCost(view: WebsiteBillingView, style: StyleOption | undefined): CostNote {
  const cents = (view.websiteCents ?? 0) + stylePriceCents(style, view.interval)
  if (cents === 0) return { kind: 'none' }
  if (view.status === 'comp') return { kind: 'included' }
  if (view.status === 'refused') return { kind: 'blocked', cents }
  return { kind: 'adds', cents, trial: view.trial }
}

/**
 * Changing a saved website from `from` to `to`. Moving onto a premium style is
 * adding (refused when the subscription does not allow it, even if it costs
 * less than the old one); leaving one for a cheaper style takes the difference off.
 */
export function styleChangeCost(view: WebsiteBillingView, from: StyleOption | undefined, to: StyleOption | undefined): CostNote {
  if (!to || from?.slug === to.slug) return { kind: 'none' }
  const before = stylePriceCents(from, view.interval)
  const after = stylePriceCents(to, view.interval)
  if (before === 0 && after === 0) return { kind: 'none' }
  if (view.status === 'comp') return { kind: 'included' }
  if (after > 0 && view.status === 'refused') return { kind: 'blocked', cents: after }
  if (after > before) return { kind: 'adds', cents: after - before, trial: view.trial }
  if (after < before) return { kind: 'removes', cents: before - after }
  return { kind: 'none' }
}
