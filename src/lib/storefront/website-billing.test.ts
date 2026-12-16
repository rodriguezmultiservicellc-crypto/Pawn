import { describe, expect, it } from 'vitest'
import { addSiteIntro, newSiteCost, newWebsiteCents, styleBadge, styleChangeCost, stylePriceCents, type WebsiteBillingView } from './website-billing'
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

  it('badges: premium ALWAYS shows its price (comp adds included), free shows Free', () => {
    expect(styleBadge(vitrina, view())).toEqual({ kind: 'premium', cents: 1500, included: false })
    expect(styleBadge(vitrina, view({ interval: 'year' }))).toEqual({ kind: 'premium', cents: 18000, included: false })
    expect(styleBadge(vitrina, view({ status: 'comp' }))).toEqual({ kind: 'premium', cents: 1500, included: true })
    expect(styleBadge(vitrina, view({ status: 'refused' }))).toEqual({ kind: 'premium', cents: 1500, included: false })
    expect(styleBadge({ ...opt('unpriced', null), premium: true }, view())).toEqual({ kind: 'premium', cents: null, included: false })
    expect(styleBadge(luxe, view())).toEqual({ kind: 'free' })
  })

  it('any site, the first included: website + style, from the next bill', () => {
    expect(newSiteCost(view(), vitrina, 1)).toEqual({ kind: 'adds', cents: 3500, trial: false })
    expect(newSiteCost(view({ trial: true }), luxe, 2)).toEqual({ kind: 'adds', cents: 2000, trial: true })
    expect(newSiteCost(view({ status: 'comp' }), vitrina, 1)).toEqual({ kind: 'included', cents: 3500 })
    expect(newSiteCost(view({ status: 'refused' }), luxe, 1)).toEqual({ kind: 'blocked', cents: 2000 })
    expect(newSiteCost(view({ websiteCents: null, status: 'refused' }), luxe, 1)).toEqual({ kind: 'none' })
  })

  it('the first site is billed too (Eddy, 2026-12-16): website price + a premium style', () => {
    expect(newWebsiteCents(view(), 0)).toBe(2000)
    expect(newWebsiteCents(view(), 1)).toBe(2000)
    expect(newWebsiteCents(view({ websiteCents: null }), 0)).toBe(0)
    expect(newSiteCost(view(), luxe, 0)).toEqual({ kind: 'adds', cents: 2000, trial: false })
    expect(newSiteCost(view({ status: 'refused' }), luxe, 0)).toEqual({ kind: 'blocked', cents: 2000 })
    expect(newSiteCost(view({ websiteCents: null, status: 'refused' }), luxe, 0)).toEqual({ kind: 'none' })
    expect(newSiteCost(view(), vitrina, 0)).toEqual({ kind: 'adds', cents: 3500, trial: false })
    expect(newSiteCost(view({ status: 'comp' }), vitrina, 0)).toEqual({ kind: 'included', cents: 3500 })
  })

  it('the add form: the website price from the first website; comp keeps the normal sentence, marked comp', () => {
    expect(addSiteIntro(view(), 0)).toEqual({ kind: 'paid', cents: 2000, comp: false })
    expect(addSiteIntro(view({ websiteCents: null }), 0)).toEqual({ kind: 'free', comp: false })
    expect(addSiteIntro(view(), 1)).toEqual({ kind: 'paid', cents: 2000, comp: false })
    expect(addSiteIntro(view({ interval: 'year', websiteCents: 24000 }), 2)).toEqual({ kind: 'paid', cents: 24000, comp: false })
    expect(addSiteIntro(view({ websiteCents: null }), 1)).toEqual({ kind: 'free', comp: false })
    expect(addSiteIntro(view({ status: 'comp' }), 0)).toEqual({ kind: 'paid', cents: 2000, comp: true })
    expect(addSiteIntro(view({ status: 'comp' }), 3)).toEqual({ kind: 'paid', cents: 2000, comp: true })
  })

  it('a style change: adds, removes, blocked, included', () => {
    expect(styleChangeCost(view(), luxe, vitrina)).toEqual({ kind: 'adds', cents: 1500, trial: false })
    expect(styleChangeCost(view(), vitrina, luxe)).toEqual({ kind: 'removes', cents: 1500 })
    expect(styleChangeCost(view(), vitrina, gala)).toEqual({ kind: 'removes', cents: 500 })
    expect(styleChangeCost(view({ status: 'refused' }), vitrina, gala)).toEqual({ kind: 'blocked', cents: 1000 })
    expect(styleChangeCost(view({ status: 'refused' }), vitrina, luxe)).toEqual({ kind: 'removes', cents: 1500 })
    expect(styleChangeCost(view({ status: 'comp' }), luxe, vitrina)).toEqual({ kind: 'included', cents: 1500 })
    expect(styleChangeCost(view({ status: 'comp' }), vitrina, luxe)).toEqual({ kind: 'none' })
    expect(styleChangeCost(view(), luxe, luxe)).toEqual({ kind: 'none' })
    expect(styleChangeCost(view(), luxe, opt('deals', 0))).toEqual({ kind: 'none' })
  })
})
