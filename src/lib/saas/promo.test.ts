import { describe, expect, it } from 'vitest'
import {
  cleanReviewUrl,
  isPromoPriceId,
  missingReviews,
  promoReminderDue,
  planPrice,
  promoApplies,
  promoEndsAt,
  promoSettingsFrom,
  promoState,
  PROMO_DEFAULTS,
  type PlanPriceFields,
  type PromoStore,
} from './promo'

const plan: PlanPriceFields = {
  price_monthly_cents: 12900,
  price_yearly_cents: 129000,
  stripe_price_monthly_id: 'p_m',
  stripe_price_yearly_id: 'p_y',
  promo_price_monthly_cents: 7900,
  promo_price_yearly_cents: 79000,
  stripe_promo_price_monthly_id: 'pp_m',
  stripe_promo_price_yearly_id: 'pp_y',
}

describe('planPrice', () => {
  it('list price without the promo', () => {
    expect(planPrice(plan, 'monthly', false)).toEqual({ cents: 12900, priceId: 'p_m', promo: false, listCents: 12900 })
    expect(planPrice(plan, 'yearly', false)).toEqual({ cents: 129000, priceId: 'p_y', promo: false, listCents: 129000 })
  })
  it('promo price with it', () => {
    expect(planPrice(plan, 'monthly', true)).toEqual({ cents: 7900, priceId: 'pp_m', promo: true, listCents: 12900 })
    expect(planPrice(plan, 'yearly', true)).toEqual({ cents: 79000, priceId: 'pp_y', promo: true, listCents: 129000 })
  })
  it('a plan with no promo price charges list', () => {
    const noPromo = { ...plan, promo_price_monthly_cents: null, stripe_promo_price_monthly_id: null }
    expect(planPrice(noPromo, 'monthly', true)).toMatchObject({ cents: 12900, priceId: 'p_m', promo: false })
  })
  it('a promo price not on Stripe yet gives no price id (checkout refuses)', () => {
    expect(planPrice({ ...plan, stripe_promo_price_yearly_id: null }, 'yearly', true)).toMatchObject({
      cents: 79000,
      priceId: null,
      promo: true,
    })
  })
  it('knows its promo prices', () => {
    expect(isPromoPriceId(plan, 'pp_m')).toBe(true)
    expect(isPromoPriceId(plan, 'pp_y')).toBe(true)
    expect(isPromoPriceId(plan, 'p_m')).toBe(false)
    expect(isPromoPriceId(plan, null)).toBe(false)
  })
})

describe('promoSettingsFrom', () => {
  it('reads the setting, defaults for anything bad', () => {
    expect(promoSettingsFrom({ name: 'Promotional 2027', per_state: 20, months: 6, open_until: '2027-12-31' })).toEqual(PROMO_DEFAULTS)
    expect(promoSettingsFrom(null)).toEqual(PROMO_DEFAULTS)
    expect(promoSettingsFrom({ per_state: -1, months: 'x', open_until: 'soon' })).toEqual(PROMO_DEFAULTS)
    expect(promoSettingsFrom({ open_until: null }).openUntil).toBeNull()
  })
})

describe('promoState', () => {
  const S = PROMO_DEFAULTS
  const store = (over: Partial<PromoStore>): PromoStore => ({
    promo_price: true,
    promo_started_at: null,
    promo_review_capterra_at: null,
    promo_review_website_at: null,
    ...over,
  })
  const now = '2027-03-01T12:00:00.000Z'

  it('not on the promo', () => {
    expect(promoState(store({ promo_price: false }), S, '2027-03-01', now)).toEqual({ kind: 'none' })
  })
  it('marked, not subscribed: pays promo until open_until, list after', () => {
    expect(promoState(store({}), S, '2027-12-31', now)).toEqual({ kind: 'not_started', openUntil: '2027-12-31' })
    const late = promoState(store({}), S, '2028-01-01', now)
    expect(late).toEqual({ kind: 'closed', openUntil: '2027-12-31' })
    expect(promoApplies(late)).toBe(false)
  })
  it('six months from the start, then ended without both reviews', () => {
    const s = store({ promo_started_at: '2027-01-15T10:00:00.000Z' })
    expect(promoEndsAt(s, S)).toBe('2027-07-15T10:00:00.000Z')
    expect(promoState(s, S, '2027-03-01', now)).toEqual({ kind: 'running', endsAt: '2027-07-15T10:00:00.000Z' })
    const ended = promoState(s, S, '2027-07-16', '2027-07-16T00:00:00.000Z')
    expect(ended).toEqual({ kind: 'ended', endedAt: '2027-07-15T10:00:00.000Z' })
    expect(promoApplies(ended)).toBe(false)
    expect(promoState({ ...s, promo_review_capterra_at: now }, S, '2027-07-16', '2027-07-16T00:00:00.000Z').kind).toBe('ended')
  })
  it('both reviews: kept, even after the six months', () => {
    const kept = promoState(
      store({ promo_started_at: '2027-01-15T10:00:00.000Z', promo_review_capterra_at: now, promo_review_website_at: now }),
      S,
      '2028-05-01',
      '2028-05-01T00:00:00.000Z',
    )
    expect(kept).toEqual({ kind: 'kept' })
    expect(promoApplies(kept)).toBe(true)
  })
})

describe('the reminder (patches/0290)', () => {
  const S = PROMO_DEFAULTS
  const base: PromoStore = {
    promo_price: true,
    promo_started_at: '2027-01-15T10:00:00.000Z',
    promo_review_capterra_at: null,
    promo_review_website_at: null,
    promo_reminded_at: null,
  }
  const at = (now: string, store = base) => promoReminderDue(promoState(store, S, now.slice(0, 10), now), store, now)

  it('due from 30 days before the end, not before', () => {
    expect(at('2027-06-14T10:00:00.000Z')).toBe(false)
    expect(at('2027-06-15T10:00:00.000Z')).toBe(true)
    expect(at('2027-07-10T00:00:00.000Z')).toBe(true)
  })
  it('never twice, never once kept or ended, never off the promo', () => {
    expect(at('2027-07-01T00:00:00.000Z', { ...base, promo_reminded_at: '2027-06-16T00:00:00.000Z' })).toBe(false)
    expect(at('2027-07-01T00:00:00.000Z', { ...base, promo_review_capterra_at: 'x', promo_review_website_at: 'y' })).toBe(false)
    expect(at('2027-08-01T00:00:00.000Z')).toBe(false)
    expect(at('2027-07-01T00:00:00.000Z', { ...base, promo_price: false })).toBe(false)
  })
  it('says which review is missing', () => {
    expect(missingReviews(base)).toEqual(['capterra', 'website'])
    expect(missingReviews({ ...base, promo_review_capterra_at: 'x' })).toEqual(['website'])
  })
  it('review links: https only', () => {
    expect(cleanReviewUrl('https://www.capterra.com/p/123/sol')).toBe('https://www.capterra.com/p/123/sol')
    expect(cleanReviewUrl('http://x.com')).toBeNull()
    expect(cleanReviewUrl('javascript:alert(1)')).toBeNull()
    expect(cleanReviewUrl('')).toBeNull()
    expect(promoSettingsFrom({ review_website_url: 'https://soljewelrysuite.com/review' }).reviewWebsiteUrl).toBe(
      'https://soljewelrysuite.com/review',
    )
  })
})
