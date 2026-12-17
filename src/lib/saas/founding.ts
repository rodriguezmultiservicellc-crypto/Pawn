/**
 * The price a store pays for a plan (patches/0286): the plan's founding price
 * when the store is a founding store (`tenants.founding_store`, set by the
 * superadmin) and the plan has one, else its list price. Pure — checkout,
 * change-plan, the owner's Billing page and the revenue numbers all ask here.
 */

export type PlanPriceFields = {
  price_monthly_cents: number
  price_yearly_cents: number | null
  stripe_price_monthly_id: string | null
  stripe_price_yearly_id: string | null
  founding_price_monthly_cents: number | null
  founding_price_yearly_cents: number | null
  stripe_founding_price_monthly_id: string | null
  stripe_founding_price_yearly_id: string | null
}

export type PlanCycle = 'monthly' | 'yearly'

export type PlanPrice = {
  /** null = the plan has no price on that cycle. */
  cents: number | null
  /** The Stripe price to charge; null = not on Stripe yet. */
  priceId: string | null
  founding: boolean
  /** The list price, to show next to a founding one. */
  listCents: number | null
}

export function hasFoundingPrice(plan: PlanPriceFields, cycle: PlanCycle): boolean {
  const cents = cycle === 'monthly' ? plan.founding_price_monthly_cents : plan.founding_price_yearly_cents
  return cents != null && cents > 0
}

export function planPrice(plan: PlanPriceFields, cycle: PlanCycle, foundingStore: boolean): PlanPrice {
  const listCents = cycle === 'monthly' ? plan.price_monthly_cents : plan.price_yearly_cents
  if (foundingStore && hasFoundingPrice(plan, cycle)) {
    return {
      cents: cycle === 'monthly' ? plan.founding_price_monthly_cents : plan.founding_price_yearly_cents,
      priceId: cycle === 'monthly' ? plan.stripe_founding_price_monthly_id : plan.stripe_founding_price_yearly_id,
      founding: true,
      listCents,
    }
  }
  return {
    cents: listCents,
    priceId: cycle === 'monthly' ? plan.stripe_price_monthly_id : plan.stripe_price_yearly_id,
    founding: false,
    listCents,
  }
}

/** Is this Stripe price one of the plan's founding prices? (the webhook) */
export function isFoundingPriceId(plan: Pick<PlanPriceFields, 'stripe_founding_price_monthly_id' | 'stripe_founding_price_yearly_id'>, priceId: string | null | undefined): boolean {
  if (!priceId) return false
  return priceId === plan.stripe_founding_price_monthly_id || priceId === plan.stripe_founding_price_yearly_id
}
