import { describe, expect, it } from 'vitest'
import { isFoundingPriceId, planPrice, type PlanPriceFields } from './founding'

const plan: PlanPriceFields = {
  price_monthly_cents: 12900,
  price_yearly_cents: 129000,
  stripe_price_monthly_id: 'p_m',
  stripe_price_yearly_id: 'p_y',
  founding_price_monthly_cents: 7900,
  founding_price_yearly_cents: 79000,
  stripe_founding_price_monthly_id: 'pf_m',
  stripe_founding_price_yearly_id: 'pf_y',
}

describe('planPrice', () => {
  it('list price for a regular store', () => {
    expect(planPrice(plan, 'monthly', false)).toEqual({ cents: 12900, priceId: 'p_m', founding: false, listCents: 12900 })
    expect(planPrice(plan, 'yearly', false)).toEqual({ cents: 129000, priceId: 'p_y', founding: false, listCents: 129000 })
  })

  it('founding price for a founding store', () => {
    expect(planPrice(plan, 'monthly', true)).toEqual({ cents: 7900, priceId: 'pf_m', founding: true, listCents: 12900 })
    expect(planPrice(plan, 'yearly', true)).toEqual({ cents: 79000, priceId: 'pf_y', founding: true, listCents: 129000 })
  })

  it('a founding store on a plan with no founding price pays list', () => {
    const noFounding = { ...plan, founding_price_monthly_cents: null, stripe_founding_price_monthly_id: null }
    expect(planPrice(noFounding, 'monthly', true)).toMatchObject({ cents: 12900, priceId: 'p_m', founding: false })
  })

  it('a founding price not on Stripe yet gives no price id (checkout refuses)', () => {
    expect(planPrice({ ...plan, stripe_founding_price_yearly_id: null }, 'yearly', true)).toMatchObject({
      cents: 79000,
      priceId: null,
      founding: true,
    })
  })
})

describe('isFoundingPriceId', () => {
  it('knows the founding prices', () => {
    expect(isFoundingPriceId(plan, 'pf_m')).toBe(true)
    expect(isFoundingPriceId(plan, 'pf_y')).toBe(true)
    expect(isFoundingPriceId(plan, 'p_m')).toBe(false)
    expect(isFoundingPriceId(plan, null)).toBe(false)
  })
})
