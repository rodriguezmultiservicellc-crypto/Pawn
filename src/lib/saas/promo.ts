/**
 * "Promotional 2027" (patches/0286 → 0289; Eddy, 2026-12-17). A store marked
 * for the promo (`tenants.promo_price`, Admin > Billing, at most `per_state`
 * stores of one state) pays each plan's promo price:
 *   - it must subscribe by `open_until` (2027-12-31, the shop's own day);
 *   - the price lasts `months` (6) from the day its subscription first landed
 *     on a promo price (`promo_started_at`);
 *   - with BOTH reviews (Capterra + Sol's website) it keeps it for life while
 *     subscribed; its subscription ending ends it (the webhook);
 *   - on a plan change it pays the NEW plan's promo price.
 * Pure: checkout, change-plan, the owner's Billing page, the expiry job and
 * the revenue numbers all ask here.
 */

export type PlanPriceFields = {
  price_monthly_cents: number
  price_yearly_cents: number | null
  stripe_price_monthly_id: string | null
  stripe_price_yearly_id: string | null
  promo_price_monthly_cents: number | null
  promo_price_yearly_cents: number | null
  stripe_promo_price_monthly_id: string | null
  stripe_promo_price_yearly_id: string | null
}

export type PlanCycle = 'monthly' | 'yearly'

export type PlanPrice = {
  /** null = the plan has no price on that cycle. */
  cents: number | null
  /** The Stripe price to charge; null = not on Stripe yet. */
  priceId: string | null
  promo: boolean
  /** The list price, to show next to a promo one. */
  listCents: number | null
}

/** platform_settings 'promo'. */
export type PromoSettings = {
  name: string
  perState: number
  months: number
  /** YYYY-MM-DD, the last day a store can join; null = no end. */
  openUntil: string | null
  /** Where to leave each review (https), sent in the reminder; null = not set. */
  reviewCapterraUrl: string | null
  reviewWebsiteUrl: string | null
}

export const PROMO_DEFAULTS: PromoSettings = {
  name: 'Promotional 2027',
  perState: 20,
  months: 6,
  openUntil: '2027-12-31',
  reviewCapterraUrl: null,
  reviewWebsiteUrl: null,
}

/** The reminder goes out this many days before the months end (patches/0290). */
export const PROMO_REMINDER_DAYS = 30

/** An https link, else null. */
export function cleanReviewUrl(v: unknown): string | null {
  if (typeof v !== 'string' || v.trim() === '') return null
  try {
    const u = new URL(v.trim())
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null
  } catch {
    return null
  }
}

/** Reads the setting leniently (a bad field = its default). */
export function promoSettingsFrom(value: unknown): PromoSettings {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const int = (x: unknown, d: number) =>
    typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 9999 ? x : d
  return {
    name: typeof v.name === 'string' && v.name.trim() ? v.name.trim() : PROMO_DEFAULTS.name,
    perState: int(v.per_state, PROMO_DEFAULTS.perState),
    months: int(v.months, PROMO_DEFAULTS.months),
    openUntil:
      typeof v.open_until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.open_until)
        ? v.open_until
        : v.open_until === null
          ? null
          : PROMO_DEFAULTS.openUntil,
    reviewCapterraUrl: cleanReviewUrl(v.review_capterra_url),
    reviewWebsiteUrl: cleanReviewUrl(v.review_website_url),
  }
}

export type PromoStore = {
  promo_price: boolean
  promo_started_at: string | null
  promo_review_capterra_at: string | null
  promo_review_website_at: string | null
  /** The reminder went out (patches/0290); omitted = not read. */
  promo_reminded_at?: string | null
}

/** The reviews still missing, in a fixed order. */
export function missingReviews(store: PromoStore): Array<'capterra' | 'website'> {
  const out: Array<'capterra' | 'website'> = []
  if (!store.promo_review_capterra_at) out.push('capterra')
  if (!store.promo_review_website_at) out.push('website')
  return out
}

/** Both reviews in: the promo is kept for life while subscribed. */
export function promoKept(store: PromoStore): boolean {
  return !!store.promo_review_capterra_at && !!store.promo_review_website_at
}

/** The day the 6 months end (UTC ISO); null when they have not started. */
export function promoEndsAt(store: PromoStore, settings: PromoSettings): string | null {
  if (!store.promo_started_at) return null
  const d = new Date(store.promo_started_at)
  if (Number.isNaN(d.getTime())) return null
  d.setUTCMonth(d.getUTCMonth() + settings.months)
  return d.toISOString()
}

export type PromoState =
  | { kind: 'none' }
  /** Marked, not subscribed yet; must subscribe by `openUntil`. */
  | { kind: 'not_started'; openUntil: string | null }
  /** Marked too late to join: pays list. */
  | { kind: 'closed'; openUntil: string }
  | { kind: 'running'; endsAt: string }
  | { kind: 'kept' }
  /** The months are over and the reviews are not both in: list price (the job moves it). */
  | { kind: 'ended'; endedAt: string }

/**
 * Where a promo store stands. `today` = the shop's day (YYYY-MM-DD), `now` =
 * the moment (ISO).
 */
export function promoState(
  store: PromoStore,
  settings: PromoSettings,
  today: string,
  now: string,
): PromoState {
  if (!store.promo_price) return { kind: 'none' }
  if (!store.promo_started_at) {
    if (settings.openUntil && today > settings.openUntil) return { kind: 'closed', openUntil: settings.openUntil }
    return { kind: 'not_started', openUntil: settings.openUntil }
  }
  if (promoKept(store)) return { kind: 'kept' }
  const endsAt = promoEndsAt(store, settings)
  if (endsAt && now >= endsAt) return { kind: 'ended', endedAt: endsAt }
  return { kind: 'running', endsAt: endsAt ?? now }
}

/**
 * Is the reminder due? Running (so not kept, not ended), not reminded yet,
 * and within PROMO_REMINDER_DAYS of the end. A store that joined with less
 * than that left is reminded at once.
 */
export function promoReminderDue(state: PromoState, store: PromoStore, now: string): boolean {
  if (state.kind !== 'running' || store.promo_reminded_at) return false
  const ends = Date.parse(state.endsAt)
  const at = Date.parse(now)
  if (Number.isNaN(ends) || Number.isNaN(at)) return false
  return ends - at <= PROMO_REMINDER_DAYS * 86_400_000
}

/** Does the store pay promo prices right now (checkout, plan change, the page)? */
export function promoApplies(state: PromoState): boolean {
  return state.kind === 'not_started' || state.kind === 'running' || state.kind === 'kept'
}

export function hasPromoPrice(plan: PlanPriceFields, cycle: PlanCycle): boolean {
  const cents = cycle === 'monthly' ? plan.promo_price_monthly_cents : plan.promo_price_yearly_cents
  return cents != null && cents > 0
}

/** The price to charge: the plan's promo price when `promo` and the plan has one, else list. */
export function planPrice(plan: PlanPriceFields, cycle: PlanCycle, promo: boolean): PlanPrice {
  const listCents = cycle === 'monthly' ? plan.price_monthly_cents : plan.price_yearly_cents
  if (promo && hasPromoPrice(plan, cycle)) {
    return {
      cents: cycle === 'monthly' ? plan.promo_price_monthly_cents : plan.promo_price_yearly_cents,
      priceId: cycle === 'monthly' ? plan.stripe_promo_price_monthly_id : plan.stripe_promo_price_yearly_id,
      promo: true,
      listCents,
    }
  }
  return {
    cents: listCents,
    priceId: cycle === 'monthly' ? plan.stripe_price_monthly_id : plan.stripe_price_yearly_id,
    promo: false,
    listCents,
  }
}

/** Is this Stripe price one of the plan's promo prices? (the webhook) */
export function isPromoPriceId(
  plan: Pick<PlanPriceFields, 'stripe_promo_price_monthly_id' | 'stripe_promo_price_yearly_id'>,
  priceId: string | null | undefined,
): boolean {
  if (!priceId) return false
  return priceId === plan.stripe_promo_price_monthly_id || priceId === plan.stripe_promo_price_yearly_id
}
