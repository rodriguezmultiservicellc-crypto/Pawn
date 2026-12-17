/**
 * Platform dashboard math (/admin). Pure so it is tested.
 *
 * Revenue means money actually billed: only `active` subscriptions count as
 * monthly revenue. `trialing` is shown apart as what trials would bring if
 * they convert — never folded into revenue. Plan prices are whole cents
 * (subscription_plans); a yearly plan counts as its yearly price / 12.
 *
 * The Websites add-on (patches/0257) adds to the same two numbers, on the
 * same rule: `tenant_addon_items` (what Sol last put on the shop's Stripe
 * subscription) × Sol's price of the code, for an ACTIVE subscription in
 * revenue, a trialing one apart. A yearly subscription pays 12 × the monthly
 * price once a year: / 12 = the monthly price. Valued at today's price (an
 * item still on an older Price until "Move subscribers" counts at today's).
 * A complimentary shop has no items, so it adds nothing. Sol's prices that
 * could not be read (`addonPrices: null`) leave the add-ons OUT of both
 * numbers and say so (`addonUnavailable`) — never counted as $0 (rule 53).
 */

import { amountToCents, centsForInterval } from '@/lib/saas/addon-money'

export type SubLite = {
  tenant_id: string
  plan_id: string
  status: string
  billing_cycle: 'monthly' | 'yearly'
  trial_ends_at: string | null
  /** On the plan's founding price (patches/0286); omitted = list price. */
  founding_price?: boolean
}
export type PlanLite = {
  id: string
  price_monthly_cents: number
  price_yearly_cents: number | null
  founding_price_monthly_cents?: number | null
  founding_price_yearly_cents?: number | null
}

/** One subscription's monthly value in cents. */
export function monthlyCents(
  sub: Pick<SubLite, 'plan_id' | 'billing_cycle' | 'founding_price'>,
  plans: Map<string, PlanLite>,
): number {
  const plan = plans.get(sub.plan_id)
  if (!plan) return 0
  const founding = sub.founding_price === true
  if (sub.billing_cycle === 'yearly') {
    const yearly = (founding ? plan.founding_price_yearly_cents : null) ?? plan.price_yearly_cents
    if (yearly != null) return Math.round(yearly / 12)
  }
  return (founding ? plan.founding_price_monthly_cents : null) ?? plan.price_monthly_cents
}

export type AddonItemLite = { tenant_id: string; code: string; quantity: number }
export type AddonPriceLite = { code: string; amount_monthly: number | string }

/** One add-on item's monthly value in cents for a subscription on `cycle`; 0 for a price Sol cannot read. */
export function addonMonthlyCents(
  item: Pick<AddonItemLite, 'code' | 'quantity'>,
  cycle: SubLite['billing_cycle'],
  prices: Map<string, AddonPriceLite>,
): number {
  const p = prices.get(item.code)
  const monthly = p ? amountToCents(p.amount_monthly) : null
  if (!monthly || item.quantity <= 0) return 0
  const perBill = centsForInterval(monthly, cycle === 'yearly' ? 'year' : 'month')
  return (cycle === 'yearly' ? perBill / 12 : perBill) * item.quantity
}

export type RevenueSummary = {
  /** Plans + add-ons of ACTIVE subscriptions, per month. */
  mrrCents: number
  /** Plans + add-ons of trialing subscriptions (never revenue). */
  trialCents: number
  /** The Websites add-on's part of mrrCents / trialCents. */
  addonMrrCents: number
  addonTrialCents: number
  /** Sol's add-on prices could not be read: the add-on line is "unavailable", not $0. */
  addonUnavailable: boolean
  active: number
  trialing: number
  pastDue: number
  trialsEndingSoon: number
}

export function revenueSummary(
  subs: SubLite[],
  plans: PlanLite[],
  nowIso: string,
  opts: { soonDays?: number; addonItems?: AddonItemLite[]; addonPrices?: AddonPriceLite[] | null } = {},
): RevenueSummary {
  const byId = new Map(plans.map((p) => [p.id, p]))
  const addonUnavailable = opts.addonPrices === null
  const priceBy = new Map((opts.addonPrices ?? []).map((p) => [p.code, p]))
  const itemsBy = new Map<string, AddonItemLite[]>()
  for (const i of opts.addonItems ?? []) itemsBy.set(i.tenant_id, [...(itemsBy.get(i.tenant_id) ?? []), i])
  const addons = (s: SubLite) =>
    addonUnavailable ? 0 : (itemsBy.get(s.tenant_id) ?? []).reduce((sum, i) => sum + addonMonthlyCents(i, s.billing_cycle, priceBy), 0)
  const now = Date.parse(nowIso)
  const soon = now + (opts.soonDays ?? 7) * 86_400_000
  const out: RevenueSummary = {
    mrrCents: 0,
    trialCents: 0,
    addonMrrCents: 0,
    addonTrialCents: 0,
    addonUnavailable,
    active: 0,
    trialing: 0,
    pastDue: 0,
    trialsEndingSoon: 0,
  }
  for (const s of subs) {
    if (s.status === 'active') {
      out.active++
      const a = addons(s)
      out.addonMrrCents += a
      out.mrrCents += monthlyCents(s, byId) + a
    } else if (s.status === 'trialing') {
      out.trialing++
      const a = addons(s)
      out.addonTrialCents += a
      out.trialCents += monthlyCents(s, byId) + a
      const end = s.trial_ends_at ? Date.parse(s.trial_ends_at) : NaN
      if (end >= now && end <= soon) out.trialsEndingSoon++
    } else if (s.status === 'past_due' || s.status === 'unpaid') {
      out.pastDue++
    }
  }
  return out
}

export type CrmLite = {
  stage: string
  estimated_value: number | string | null
  next_follow_up_at: string | null
  won_at: string | null
  won_amount: number | string | null
}

const num = (v: number | string | null) => (v == null ? 0 : Number(v) || 0)

/**
 * Open leads + their estimated value, follow-ups due by the end of today,
 * and leads won in the month of `today` (YYYY-MM-DD, the viewer's date).
 * `endOfTodayIso` is the instant today ends for the viewer.
 */
export function crmSummary(leads: CrmLite[], today: string, endOfTodayIso: string) {
  const month = today.slice(0, 7)
  const end = Date.parse(endOfTodayIso)
  let open = 0
  let pipeline = 0
  let due = 0
  let wonCount = 0
  let wonAmount = 0
  for (const l of leads) {
    const isOpen = l.stage !== 'won' && l.stage !== 'lost'
    if (isOpen) {
      open++
      pipeline += num(l.estimated_value)
      if (l.next_follow_up_at && Date.parse(l.next_follow_up_at) <= end) due++
    }
    if (l.stage === 'won' && l.won_at && l.won_at.slice(0, 7) === month) {
      wonCount++
      wonAmount += num(l.won_amount)
    }
  }
  return { open, pipeline, due, wonCount, wonAmount }
}
