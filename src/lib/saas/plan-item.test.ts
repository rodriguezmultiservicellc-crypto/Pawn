import { describe, expect, it } from 'vitest'
import { PlanItemError, planItemOf, type PlanItemCandidate } from './plan-item'

const PLAN_PRODUCTS = ['prod_basic', 'prod_pro', null]

const planMarked: PlanItemCandidate = {
  id: 'si_plan',
  price: {
    id: 'price_pro_m',
    product: 'prod_pro',
    metadata: { sol_kind: 'plan', plan_code: 'pro', cycle: 'monthly' },
    recurring: { interval: 'month' },
  },
}
const planLegacy: PlanItemCandidate = {
  id: 'si_plan_old',
  price: {
    id: 'price_basic_old',
    product: 'prod_basic',
    metadata: { plan_code: 'basic', cycle: 'yearly' },
    recurring: { interval: 'year' },
  },
}
const website: PlanItemCandidate = {
  id: 'si_web',
  price: {
    id: 'price_web',
    product: 'prod_website',
    metadata: { sol_kind: 'addon', addon_code: 'website' },
    recurring: { interval: 'month' },
  },
}
const style: PlanItemCandidate = {
  id: 'si_style',
  price: {
    id: 'price_luxe',
    product: { id: 'prod_style_luxe' },
    metadata: { sol_kind: 'addon', addon_code: 'style:luxe' },
    recurring: { interval: 'month' },
  },
}

const sub = (...data: PlanItemCandidate[]) => ({ items: { data } })

function errorOf(fn: () => unknown): PlanItemError {
  try {
    fn()
  } catch (e) {
    if (e instanceof PlanItemError) return e
    throw e
  }
  throw new Error('expected PlanItemError')
}

describe('planItemOf', () => {
  it('finds the only item when it is the plan', () => {
    expect(planItemOf(sub(planMarked), PLAN_PRODUCTS).id).toBe('si_plan')
  })

  it('finds the plan among add-ons, in any order', () => {
    expect(planItemOf(sub(planMarked, website, style), PLAN_PRODUCTS).id).toBe('si_plan')
    expect(planItemOf(sub(website, planMarked, style), PLAN_PRODUCTS).id).toBe('si_plan')
    expect(planItemOf(sub(style, website, planMarked), PLAN_PRODUCTS).id).toBe('si_plan')
  })

  it('finds an old plan price without the marker by its product', () => {
    expect(planItemOf(sub(website, planLegacy, style), PLAN_PRODUCTS).id).toBe('si_plan_old')
  })

  it('reads an expanded product object', () => {
    const expanded = { ...planLegacy, price: { ...planLegacy.price, product: { id: 'prod_basic' } } }
    expect(planItemOf(sub(website, expanded), PLAN_PRODUCTS).id).toBe('si_plan_old')
  })

  it('never takes an add-on for the plan, even on a plan product', () => {
    const addonOnPlanProduct = { ...website, price: { ...website.price, product: 'prod_pro' } }
    expect(errorOf(() => planItemOf(sub(addonOnPlanProduct), PLAN_PRODUCTS)).code).toBe('no_plan_item')
  })

  it('refuses when there is no plan item — never the first item', () => {
    expect(errorOf(() => planItemOf(sub(website, style), PLAN_PRODUCTS)).code).toBe('no_plan_item')
    expect(errorOf(() => planItemOf(sub(), PLAN_PRODUCTS)).code).toBe('no_plan_item')
    expect(errorOf(() => planItemOf({ items: null }, PLAN_PRODUCTS)).code).toBe('no_plan_item')
  })

  it('refuses an unmarked price on an unknown product', () => {
    const stranger = { ...planLegacy, price: { ...planLegacy.price, product: 'prod_other' } }
    expect(errorOf(() => planItemOf(sub(stranger, website), PLAN_PRODUCTS)).code).toBe('no_plan_item')
  })

  it('refuses two plan items rather than picking one', () => {
    const e = errorOf(() => planItemOf(sub(planMarked, website, planLegacy), PLAN_PRODUCTS))
    expect(e.code).toBe('several_plan_items')
    expect(e.itemIds).toEqual(['si_plan', 'si_plan_old'])
  })

  it('with no known plan products, only the marker counts', () => {
    expect(planItemOf(sub(website, planMarked), []).id).toBe('si_plan')
    expect(errorOf(() => planItemOf(sub(planLegacy), [])).code).toBe('no_plan_item')
  })
})
