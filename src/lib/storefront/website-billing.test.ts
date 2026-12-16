import { describe, expect, it } from 'vitest'
import { newSiteCost, styleBadge, styleChangeCost, stylePriceCents, type WebsiteBillingView } from './website-billing'
import type { StyleOption } from './styles'

const opt = (slug: string, priceMonthlyCents: number | null): StyleOption => ({
  slug,
  nameEn: slug,
  nameEs: null,
  descriptionEn: null,
  descriptionEs: null,
  previewImageUrl: null,
  demoUrl: null,
  removed: false,
  priceMonthlyCents,
  premium: !!priceMonthlyCents && priceMonthlyCents > 0,
  offered: true,
  colors: [],
})
const luxe = opt('luxe', null)
const vitrina = opt('vitrina', 1500)
const gala = opt('gala', 1000)

const view = (v: Partial<WebsiteBillingView> = {}): WebsiteBillingView => ({
  status: 'billable',
  trial: false,
  interval: 'month',
  websiteCents: 2000,
  ...v,
})

describe('website billing notes', () => {
  it('style price per bill: monthly, 12 × yearly, 0 when free', () => {
    expect(stylePriceCents(vitrina, 'month')).toBe(1500)
    expect(stylePriceCents(vitrina, 'year')).toBe(18000)
    expect(stylePriceCents(luxe, 'month')).toBe(0)
    expect(stylePriceCents(undefined, 'month')).toBe(0)
  })

  it('badges: premium shows its price, comp shows Included, free shows nothing', () => {
    expect(styleBadge(vitrina, view())).toEqual({ kind: 'price', cents: 1500 })
    expect(styleBadge(vitrina, view({ interval: 'year' }))).toEqual({ kind: 'price', cents: 18000 })
    expect(styleBadge(vitrina, view({ status: 'comp' }))).toEqual({ kind: 'included' })
    expect(styleBadge(luxe, view())).toBeNull()
  })

  it('a new site: website + style, from the next bill', () => {
    expect(newSiteCost(view(), vitrina)).toEqual({ kind: 'adds', cents: 3500, trial: false })
    expect(newSiteCost(view({ trial: true }), luxe)).toEqual({ kind: 'adds', cents: 2000, trial: true })
    expect(newSiteCost(view({ status: 'comp' }), vitrina)).toEqual({ kind: 'included' })
    expect(newSiteCost(view({ status: 'refused' }), luxe)).toEqual({ kind: 'blocked', cents: 2000 })
    expect(newSiteCost(view({ websiteCents: null, status: 'refused' }), luxe)).toEqual({ kind: 'none' })
  })

  it('a style change: adds, removes, blocked, included', () => {
    expect(styleChangeCost(view(), luxe, vitrina)).toEqual({ kind: 'adds', cents: 1500, trial: false })
    expect(styleChangeCost(view(), vitrina, luxe)).toEqual({ kind: 'removes', cents: 1500 })
    expect(styleChangeCost(view(), vitrina, gala)).toEqual({ kind: 'removes', cents: 500 })
    expect(styleChangeCost(view({ status: 'refused' }), vitrina, gala)).toEqual({ kind: 'blocked', cents: 1000 })
    expect(styleChangeCost(view({ status: 'refused' }), vitrina, luxe)).toEqual({ kind: 'removes', cents: 1500 })
    expect(styleChangeCost(view({ status: 'comp' }), luxe, vitrina)).toEqual({ kind: 'included' })
    expect(styleChangeCost(view(), luxe, luxe)).toEqual({ kind: 'none' })
    expect(styleChangeCost(view(), luxe, opt('deals', 0))).toEqual({ kind: 'none' })
  })
})
