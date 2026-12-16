/**
 * What Settings → Websites says about the Sol bill (patches/0257). Pure —
 * display only: the server decides again (`changeSitesWithBilling`).
 *
 * Prices are per bill: monthly, or 12 × on a yearly plan. Nothing is charged
 * at once (no proration): what is added starts on the next bill (the first
 * bill after a trial); what is removed is gone from the next bill.
 *
 * The store's FIRST website is included with the plan; every one after it
 * adds the website price (`billedWebsites`, addons.ts — the bill's own rule).
 */

import { centsForInterval } from '@/lib/saas/addon-money'
import { billedWebsites } from '@/lib/saas/addons'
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

/**
 * The badge on a style card (Eddy, 2026-12-16: a complimentary store could not
 * see what a style costs): a premium style ALWAYS shows its price per bill
 * (`cents` null = Sol has not priced it yet), and `included` adds "Included
 * for this store" on a complimentary store; a free style shows "Free".
 */
export type StyleBadge = { kind: 'premium'; cents: number | null; included: boolean } | { kind: 'free' }

export function styleBadge(o: StyleOption, view: WebsiteBillingView): StyleBadge {
  if (!o.premium) return { kind: 'free' }
  const cents = stylePriceCents(o, view.interval)
  return { kind: 'premium', cents: cents > 0 ? cents : null, included: view.status === 'comp' }
}

export type CostNote =
  | { kind: 'none' }
  /** What it would cost (`cents` per bill) — included for this complimentary store: nothing is added. */
  | { kind: 'included'; cents: number }
  /** Adds `cents` per bill, from the next bill (after the trial when `trial`). */
  | { kind: 'adds'; cents: number; trial: boolean }
  /** `cents` per bill comes off, from the next bill. */
  | { kind: 'removes'; cents: number }
  /** Would bill more, and the shop's Sol subscription does not allow adding. */
  | { kind: 'blocked'; cents: number }

/**
 * What the website itself adds when the store has `liveSites` now: nothing for
 * the first (included with the plan), the website price for every one after it
 * — the same rule as the bill (`billedWebsites`, addons.ts).
 */
export function newWebsiteCents(view: WebsiteBillingView, liveSites: number): number {
  const more = billedWebsites(liveSites + 1) - billedWebsites(liveSites)
  return more * (view.websiteCents ?? 0)
}

/**
 * Adding a website on `style` to a store that has `liveSites` now: the
 * website's own price (none for the first) + the style's.
 */
export function newSiteCost(view: WebsiteBillingView, style: StyleOption | undefined, liveSites: number): CostNote {
  const cents = newWebsiteCents(view, liveSites) + stylePriceCents(style, view.interval)
  if (cents === 0) return { kind: 'none' }
  if (view.status === 'comp') return { kind: 'included', cents }
  if (view.status === 'refused') return { kind: 'blocked', cents }
  return { kind: 'adds', cents, trial: view.trial }
}

/**
 * The cost sentence of the "add a website" form, before a style is picked:
 * - `first`: the store has no website yet — it is included with the plan;
 * - `free`: no website price is set — another website is included too;
 * - `paid`: another website adds `cents` per bill (+ a premium style's price).
 * `comp`: websites are complimentary for this store — the store still sees
 * the normal sentence (what it would cost), with "included for this store".
 */
export type AddIntro = ({ kind: 'first' } | { kind: 'free' } | { kind: 'paid'; cents: number }) & { comp: boolean }

export function addSiteIntro(view: WebsiteBillingView, liveSites: number): AddIntro {
  const comp = view.status === 'comp'
  if (liveSites === 0) return { kind: 'first', comp }
  const cents = newWebsiteCents(view, liveSites)
  return cents > 0 ? { kind: 'paid', cents, comp } : { kind: 'free', comp }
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
  if (view.status === 'comp') return after > before ? { kind: 'included', cents: after - before } : { kind: 'none' }
  if (after > 0 && view.status === 'refused') return { kind: 'blocked', cents: after }
  if (after > before) return { kind: 'adds', cents: after - before, trial: view.trial }
  if (after < before) return { kind: 'removes', cents: before - after }
  return { kind: 'none' }
}
