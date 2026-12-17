import { describe, expect, it } from 'vitest'
import { addonMonthlyCents, crmSummary, monthlyCents, revenueSummary, type PlanLite, type SubLite } from './dashboard'

const plans: PlanLite[] = [
  { id: 'basic', price_monthly_cents: 9900, price_yearly_cents: 99000 },
  { id: 'pro', price_monthly_cents: 19900, price_yearly_cents: null },
]
const sub = (over: Partial<SubLite>): SubLite => ({
  tenant_id: 't',
  plan_id: 'basic',
  status: 'active',
  billing_cycle: 'monthly',
  trial_ends_at: null,
  ...over,
})

describe('monthlyCents', () => {
  const byId = new Map(plans.map((p) => [p.id, p]))
  it('monthly plan = its monthly price; yearly = yearly / 12 rounded', () => {
    expect(monthlyCents(sub({}), byId)).toBe(9900)
    expect(monthlyCents(sub({ billing_cycle: 'yearly' }), byId)).toBe(8250)
  })
  it('a yearly cycle on a plan with no yearly price falls back to monthly; unknown plan = 0', () => {
    expect(monthlyCents(sub({ plan_id: 'pro', billing_cycle: 'yearly' }), byId)).toBe(19900)
    expect(monthlyCents(sub({ plan_id: 'gone' }), byId)).toBe(0)
  })
  it('a founding subscription counts the founding price; a plan without one, the list price', () => {
    const withFounding = new Map<string, PlanLite>([
      ['jewelry', { id: 'jewelry', price_monthly_cents: 12900, price_yearly_cents: 129000, founding_price_monthly_cents: 7900, founding_price_yearly_cents: 79000 }],
      ...byId,
    ])
    expect(monthlyCents(sub({ plan_id: 'jewelry', founding_price: true }), withFounding)).toBe(7900)
    expect(monthlyCents(sub({ plan_id: 'jewelry', founding_price: true, billing_cycle: 'yearly' }), withFounding)).toBe(6583)
    expect(monthlyCents(sub({ plan_id: 'jewelry' }), withFounding)).toBe(12900)
    expect(monthlyCents(sub({ founding_price: true }), withFounding)).toBe(9900)
  })
})

describe('revenueSummary', () => {
  it('counts only active as revenue; trials apart; past due and unpaid together', () => {
    const now = '2026-12-01T12:00:00Z'
    const r = revenueSummary(
      [
        sub({}),
        sub({ plan_id: 'pro', billing_cycle: 'yearly' }),
        sub({ status: 'trialing', trial_ends_at: '2026-12-05T00:00:00Z' }),
        sub({ status: 'trialing', trial_ends_at: '2026-12-20T00:00:00Z' }),
        sub({ status: 'trialing', trial_ends_at: '2026-11-20T00:00:00Z' }),
        sub({ status: 'past_due' }),
        sub({ status: 'unpaid' }),
        sub({ status: 'cancelled' }),
      ],
      plans,
      now,
    )
    expect(r.mrrCents).toBe(9900 + 19900)
    expect(r.active).toBe(2)
    expect(r.trialing).toBe(3)
    expect(r.trialCents).toBe(9900 * 3)
    expect(r.trialsEndingSoon).toBe(1)
    expect(r.pastDue).toBe(2)
  })
})

describe('revenueSummary — the Websites add-on', () => {
  const now = '2026-12-01T12:00:00Z'
  const addonPrices = [
    { code: 'website', amount_monthly: '20.0000' },
    { code: 'style:gala', amount_monthly: 15 },
    { code: 'style:bad', amount_monthly: '1.005' },
  ]
  const subs = [
    sub({ tenant_id: 'm' }),
    sub({ tenant_id: 'y', billing_cycle: 'yearly' }),
    sub({ tenant_id: 't', status: 'trialing', trial_ends_at: '2026-12-20T00:00:00Z' }),
    sub({ tenant_id: 'p', status: 'past_due' }),
    sub({ tenant_id: 'c', status: 'cancelled' }),
  ]
  const addonItems = [
    { tenant_id: 'm', code: 'website', quantity: 2 },
    { tenant_id: 'm', code: 'style:gala', quantity: 1 },
    { tenant_id: 'm', code: 'style:bad', quantity: 1 },
    { tenant_id: 'y', code: 'website', quantity: 1 },
    { tenant_id: 'y', code: 'style:gone', quantity: 1 },
    { tenant_id: 't', code: 'website', quantity: 1 },
    { tenant_id: 'p', code: 'website', quantity: 3 },
    { tenant_id: 'c', code: 'website', quantity: 1 },
    { tenant_id: 'm', code: 'style:gala', quantity: 0 },
    { tenant_id: 'nobody', code: 'website', quantity: 5 },
  ]

  it('active only in revenue (yearly = 12 × / 12), trials apart; past due, cancelled, unknown shops and bad prices add nothing', () => {
    const r = revenueSummary(subs, plans, now, { addonItems, addonPrices })
    expect(r.addonMrrCents).toBe(2 * 2000 + 1500 + 2000)
    expect(r.addonTrialCents).toBe(2000)
    expect(r.mrrCents).toBe(9900 + 8250 + r.addonMrrCents)
    expect(r.trialCents).toBe(9900 + 2000)
  })

  it('no add-on data = the plans alone', () => {
    const r = revenueSummary(subs, plans, now)
    expect(r).toMatchObject({ mrrCents: 9900 + 8250, addonMrrCents: 0, addonTrialCents: 0, addonUnavailable: false })
  })

  it('prices that could not be read (null): add-ons left out and marked unavailable, never counted as $0', () => {
    const r = revenueSummary(subs, plans, now, { addonItems, addonPrices: null })
    expect(r).toMatchObject({ mrrCents: 9900 + 8250, trialCents: 9900, addonMrrCents: 0, addonTrialCents: 0, addonUnavailable: true })
    expect(revenueSummary(subs, plans, now, { addonItems, addonPrices }).addonUnavailable).toBe(false)
  })

  it('addonMonthlyCents: a yearly item is billed 12 × monthly once a year = the monthly price', () => {
    const prices = new Map(addonPrices.map((p) => [p.code, p]))
    expect(addonMonthlyCents({ code: 'style:gala', quantity: 2 }, 'yearly', prices)).toBe(3000)
    expect(addonMonthlyCents({ code: 'style:gala', quantity: 2 }, 'monthly', prices)).toBe(3000)
    expect(addonMonthlyCents({ code: 'style:bad', quantity: 1 }, 'monthly', prices)).toBe(0)
  })
})

describe('crmSummary', () => {
  it('open pipeline, due follow-ups up to the end of today, won this month', () => {
    const s = crmSummary(
      [
        { stage: 'new', estimated_value: '1200.5000', next_follow_up_at: '2026-12-01T20:00:00Z', won_at: null, won_amount: null },
        { stage: 'demo', estimated_value: 800, next_follow_up_at: '2026-12-03T15:00:00Z', won_at: null, won_amount: null },
        { stage: 'contacted', estimated_value: null, next_follow_up_at: '2026-11-25T15:00:00Z', won_at: null, won_amount: null },
        { stage: 'won', estimated_value: 5000, next_follow_up_at: '2026-11-01T00:00:00Z', won_at: '2026-12-01', won_amount: '2500.0000' },
        { stage: 'won', estimated_value: null, next_follow_up_at: null, won_at: '2026-11-30', won_amount: 100 },
        { stage: 'lost', estimated_value: 900, next_follow_up_at: '2026-11-01T00:00:00Z', won_at: null, won_amount: null },
      ],
      '2026-12-01',
      '2026-12-02T04:59:59Z',
    )
    expect(s).toEqual({ open: 3, pipeline: 2000.5, due: 2, wonCount: 1, wonAmount: 2500 })
  })
})
