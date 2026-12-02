import { describe, expect, it } from 'vitest'
import { crmSummary, monthlyCents, revenueSummary, type PlanLite, type SubLite } from './dashboard'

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
