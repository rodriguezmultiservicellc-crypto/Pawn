/**
 * Platform dashboard math (/admin). Pure so it is tested.
 *
 * Revenue means money actually billed: only `active` subscriptions count as
 * monthly revenue. `trialing` is shown apart as what trials would bring if
 * they convert — never folded into revenue. Plan prices are whole cents
 * (subscription_plans); a yearly plan counts as its yearly price / 12.
 */

export type SubLite = {
  tenant_id: string
  plan_id: string
  status: string
  billing_cycle: 'monthly' | 'yearly'
  trial_ends_at: string | null
}
export type PlanLite = { id: string; price_monthly_cents: number; price_yearly_cents: number | null }

/** One subscription's monthly value in cents. */
export function monthlyCents(sub: Pick<SubLite, 'plan_id' | 'billing_cycle'>, plans: Map<string, PlanLite>): number {
  const plan = plans.get(sub.plan_id)
  if (!plan) return 0
  if (sub.billing_cycle === 'yearly' && plan.price_yearly_cents != null) {
    return Math.round(plan.price_yearly_cents / 12)
  }
  return plan.price_monthly_cents
}

export type RevenueSummary = {
  mrrCents: number
  trialCents: number
  active: number
  trialing: number
  pastDue: number
  trialsEndingSoon: number
}

export function revenueSummary(subs: SubLite[], plans: PlanLite[], nowIso: string, soonDays = 7): RevenueSummary {
  const byId = new Map(plans.map((p) => [p.id, p]))
  const now = Date.parse(nowIso)
  const soon = now + soonDays * 86_400_000
  const out: RevenueSummary = { mrrCents: 0, trialCents: 0, active: 0, trialing: 0, pastDue: 0, trialsEndingSoon: 0 }
  for (const s of subs) {
    if (s.status === 'active') {
      out.active++
      out.mrrCents += monthlyCents(s, byId)
    } else if (s.status === 'trialing') {
      out.trialing++
      out.trialCents += monthlyCents(s, byId)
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
