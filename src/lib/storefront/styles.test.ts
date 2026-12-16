import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildStyleOptions,
  cleanSiteStyle,
  colorsOf,
  DEFAULT_SITE_STYLE,
  firstOfferedStyle,
  isStylePair,
  siteStyleOf,
  styleAddonCode,
  styleDescription,
  styleName,
  STYLES_DEMO_URL,
  type StyleRows,
} from './styles'

const style = (slug: string, sort: number, extra: Partial<StyleRows['styles'][number]> = {}) => ({
  slug,
  name_en: slug[0].toUpperCase() + slug.slice(1),
  name_es: null,
  description_en: `${slug} look`,
  description_es: null,
  preview_image_url: `https://x.example/${slug}.webp`,
  demo_url: `https://${slug}.example`,
  premium_hint: false,
  sort,
  removed_at: null,
  ...extra,
})
const color = (style_slug: string, slug: string, sort: number, removed_at: string | null = null) => ({
  style_slug,
  slug,
  name_en: slug,
  name_es: null,
  swatch: ['#000000', '#ffffff'],
  sort,
  removed_at,
})

const ROWS: StyleRows = {
  styles: [
    style('modern', 1),
    style('luxe', 0, { name_es: 'Lujo', description_es: 'aspecto lujo' }),
    style('vitrina', 2, { premium_hint: true }),
    style('gala', 3, { premium_hint: true }),
    style('retro', 4, { removed_at: '2026-12-01T00:00:00Z' }),
    style('old', 5, { removed_at: '2026-12-01T00:00:00Z' }),
  ],
  colors: [
    color('luxe', 'noir', 0),
    color('luxe', 'ivory', 1),
    color('luxe', 'gone', 2, '2026-12-01T00:00:00Z'),
    color('modern', 'white', 0),
    color('vitrina', 'gold', 0),
    color('gala', 'red', 0),
    color('retro', 'teal', 0),
    color('old', 'grey', 0),
  ],
  prices: [
    { code: 'website', amount_monthly: 20 },
    { code: 'style:vitrina', amount_monthly: 15 },
    { code: 'style:modern', amount_monthly: 0 },
  ],
  inUse: [{ style: 'retro', color: 'teal' }, { style: 'luxe', color: 'noir' }],
}

describe('buildStyleOptions', () => {
  const opts = buildStyleOptions(ROWS)

  it('lists live styles in catalog order, plus a removed style a site is still on', () => {
    expect(opts.map((o) => o.slug)).toEqual(['luxe', 'modern', 'vitrina', 'gala', 'retro'])
  })

  it('premium = priced above 0; no price row = included', () => {
    const by = Object.fromEntries(opts.map((o) => [o.slug, o]))
    expect(by.vitrina).toMatchObject({ premium: true, priceMonthlyCents: 1500, offered: true })
    expect(by.modern).toMatchObject({ premium: false, priceMonthlyCents: 0, offered: true })
    expect(by.luxe).toMatchObject({ premium: false, priceMonthlyCents: null, offered: true })
  })

  it('a premium-hinted style with no price is not offered (never given away)', () => {
    expect(opts.find((o) => o.slug === 'gala')).toMatchObject({ premium: false, offered: false })
    expect(isStylePair(opts, 'gala', 'red')).toBe(false)
  })

  it('a removed style stays for its site but is never offered', () => {
    expect(opts.find((o) => o.slug === 'retro')).toMatchObject({ removed: true, offered: false })
    expect(isStylePair(opts, 'retro', 'teal')).toBe(false)
  })

  it('a removed color is left out unless a site is on it', () => {
    expect(colorsOf(opts, 'luxe').map((c) => c.slug)).toEqual(['noir', 'ivory'])
    const withGone = buildStyleOptions({ ...ROWS, inUse: [{ style: 'luxe', color: 'gone' }] })
    expect(colorsOf(withGone, 'luxe').map((c) => [c.slug, c.removed])).toEqual([
      ['noir', false],
      ['ivory', false],
      ['gone', true],
    ])
    expect(isStylePair(withGone, 'luxe', 'gone')).toBe(false)
  })

  it('a price in part of a cent reads as no price (a hinted style is then not offered)', () => {
    const odd = buildStyleOptions({ ...ROWS, prices: [{ code: 'style:vitrina', amount_monthly: 15.005 }] })
    expect(odd.find((o) => o.slug === 'vitrina')).toMatchObject({ priceMonthlyCents: null, offered: false })
  })

  it('names and descriptions in the person language, English when Spanish is missing', () => {
    const luxe = opts[0]
    expect(styleName(luxe, 'es')).toBe('Lujo')
    expect(styleName(luxe, 'en')).toBe('Luxe')
    expect(styleName(opts[1], 'es')).toBe('Modern')
    expect(styleDescription(luxe, 'es')).toBe('aspecto lujo')
    expect(styleDescription(opts[1], 'es')).toBe('modern look')
  })
})

describe('pairs', () => {
  const opts = buildStyleOptions(ROWS)

  it('isStylePair takes only an offered style and a live color of it', () => {
    expect(isStylePair(opts, 'luxe', 'noir')).toBe(true)
    expect(isStylePair(opts, 'vitrina', 'gold')).toBe(true)
    expect(isStylePair(opts, 'luxe', 'white')).toBe(false)
    expect(isStylePair(opts, 'nope', 'noir')).toBe(false)
    expect(isStylePair(opts, 'LUXE', 'noir')).toBe(false)
    expect(isStylePair(opts, 'luxe', null)).toBe(false)
    expect(isStylePair(opts, ['luxe'], 'noir')).toBe(false)
  })

  it('cleanSiteStyle checks the shape only', () => {
    expect(cleanSiteStyle({ style: 'modern', color: 'mist' })).toEqual({ style: 'modern', color: 'mist' })
    expect(cleanSiteStyle({ style: 'Modern', color: 'mist' })).toBeNull()
    expect(cleanSiteStyle({ style: 'a'.repeat(41), color: 'mist' })).toBeNull()
    expect(cleanSiteStyle(null)).toBeNull()
    expect(cleanSiteStyle('luxe:noir')).toBeNull()
  })

  it('siteStyleOf reads the row and falls back to the default', () => {
    expect(siteStyleOf({ style: 'deals', style_variation: 'royal' })).toEqual({ style: 'deals', color: 'royal' })
    expect(siteStyleOf({ style: null, style_variation: 'royal' })).toEqual(DEFAULT_SITE_STYLE)
    expect(siteStyleOf(null)).toEqual(DEFAULT_SITE_STYLE)
  })

  it('firstOfferedStyle prefers the default, else the first offered style', () => {
    expect(firstOfferedStyle(opts)).toEqual(DEFAULT_SITE_STYLE)
    const noLuxe = buildStyleOptions({ ...ROWS, styles: ROWS.styles.filter((s) => s.slug !== 'luxe') })
    expect(firstOfferedStyle(noLuxe)).toEqual({ style: 'modern', color: 'white' })
    expect(firstOfferedStyle([])).toBeNull()
  })

  it('a style price code', () => {
    expect(styleAddonCode('vitrina')).toBe('style:vitrina')
  })
})

describe('the seed and the defaults', () => {
  it('the default pair is in the catalog seed of patches/0257, and is the columns default of 0256', () => {
    const seed = readFileSync(resolve(__dirname, '../../../patches/0257-website-addon-catalog.sql'), 'utf8')
    expect(seed).toMatch(/\('luxe', 'noir', 'Noir'/)
    const sql = readFileSync(resolve(__dirname, '../../../patches/0256-storefront-site-style.sql'), 'utf8')
    expect(sql).toMatch(/style TEXT NOT NULL DEFAULT 'luxe'/)
    expect(sql).toMatch(/style_variation TEXT NOT NULL DEFAULT 'noir'/)
    expect(DEFAULT_SITE_STYLE).toEqual({ style: 'luxe', color: 'noir' })
  })

  it('links the live demos', () => {
    expect(STYLES_DEMO_URL).toBe('https://soljewelrysuite.com/storefronts')
  })
})
