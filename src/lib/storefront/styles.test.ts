import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  cleanSiteStyle,
  DEFAULT_SITE_STYLE,
  isStylePair,
  SITE_STYLES,
  STYLE_PAIRS,
  colorsOf,
  siteStyleOf,
  STYLES_DEMO_URL,
} from './styles'

describe('site styles', () => {
  it('lists the 9 pairs of the website builder', () => {
    expect(STYLE_PAIRS.map(([s, v]) => `${s}:${v}`)).toEqual([
      'luxe:noir', 'luxe:ivory', 'luxe:emerald',
      'modern:white', 'modern:sand', 'modern:mist',
      'deals:classic', 'deals:royal', 'deals:green',
    ])
  })

  it('matches the CHECK in patches/0256 (change both)', () => {
    const sql = readFileSync(resolve(__dirname, '../../../patches/0256-storefront-site-style.sql'), 'utf8')
    const check = sql.slice(sql.indexOf('ADD CONSTRAINT storefront_sites_style'))
    const pairs = [...check.slice(0, check.indexOf(';')).matchAll(/\('([a-z]+)', '([a-z]+)'\)/g)].map((m) => `${m[1]}:${m[2]}`)
    expect(pairs).toEqual(STYLE_PAIRS.map(([s, v]) => `${s}:${v}`))
    expect(sql).toMatch(/style TEXT NOT NULL DEFAULT 'luxe'/)
    expect(sql).toMatch(/style_variation TEXT NOT NULL DEFAULT 'noir'/)
  })

  it('matches the catalog seed in patches/0257 — pairs and swatches (change both)', () => {
    const sql = readFileSync(resolve(__dirname, '../../../patches/0257-website-addon-catalog.sql'), 'utf8')
    const seed = sql.slice(sql.indexOf('INSERT INTO public.storefront_style_colors'))
    const rows = [
      ...seed.slice(0, seed.indexOf(';')).matchAll(/\('([a-z]+)', '([a-z]+)', '[^']+', '[^']+', ARRAY\['(#[0-9a-f]{6})', '(#[0-9a-f]{6})'\]/g),
    ].map((m) => `${m[1]}:${m[2]}:${m[3]}:${m[4]}`)
    expect(rows).toEqual(
      SITE_STYLES.flatMap((s) => s.colors.map((c) => `${s.key}:${c.key}:${c.swatch[0]}:${c.swatch[1]}`)),
    )
  })

  it('links the live demos', () => {
    expect(STYLES_DEMO_URL).toBe('https://soljewelrysuite.com/storefronts')
  })

  it('default is Luxe · Noir', () => {
    expect(DEFAULT_SITE_STYLE).toEqual({ style: 'luxe', color: 'noir' })
  })

  it('isStylePair takes only an allowed pair', () => {
    expect(isStylePair('luxe', 'noir')).toBe(true)
    expect(isStylePair('deals', 'green')).toBe(true)
    expect(isStylePair('luxe', 'white')).toBe(false)
    expect(isStylePair('vitrina', 'noir')).toBe(false)
    expect(isStylePair('LUXE', 'noir')).toBe(false)
    expect(isStylePair('luxe', null)).toBe(false)
    expect(isStylePair(undefined, undefined)).toBe(false)
    expect(isStylePair(['luxe'], 'noir')).toBe(false)
  })

  it('cleanSiteStyle reads untrusted input', () => {
    expect(cleanSiteStyle({ style: 'modern', color: 'mist' })).toEqual({ style: 'modern', color: 'mist' })
    expect(cleanSiteStyle({ style: 'modern', color: 'noir' })).toBeNull()
    expect(cleanSiteStyle(null)).toBeNull()
    expect(cleanSiteStyle('luxe:noir')).toBeNull()
  })

  it('siteStyleOf reads the row (column style_variation = color) and falls back to the default', () => {
    expect(siteStyleOf({ style: 'deals', style_variation: 'royal' })).toEqual({ style: 'deals', color: 'royal' })
    expect(siteStyleOf({ style: 'deals', style_variation: 'noir' })).toEqual(DEFAULT_SITE_STYLE)
    expect(siteStyleOf(null)).toEqual(DEFAULT_SITE_STYLE)
  })

  it('every color has a two-hex swatch', () => {
    for (const s of SITE_STYLES) {
      expect(colorsOf(s.key)).toHaveLength(3)
      for (const v of s.colors) for (const c of v.swatch) expect(c).toMatch(/^#[0-9a-f]{6}$/)
    }
  })
})
