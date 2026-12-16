import { describe, expect, it } from 'vitest'
import {
  FLYER_PRODUCTION_URL,
  flyerAddressLine,
  flyerBaseUrl,
  flyerHref,
  flyerShortAddress,
  flyerState,
  flyerStoreUrl,
  flyerTagline,
  parseFlyerLang,
  parseFlyerLayout,
} from './flyer'

const open = { has_retail: true, public_slug: 'eddys', public_landing_enabled: true, public_catalog_enabled: true }

describe('flyerState', () => {
  it('only an online store open to the public gets a flyer', () => {
    expect(flyerState(open)).toEqual({ ok: true, slug: 'eddys' })
    expect(flyerState(null)).toEqual({ ok: false, reason: 'no_retail' })
    expect(flyerState({ ...open, has_retail: false })).toEqual({ ok: false, reason: 'no_retail' })
    expect(flyerState({ ...open, public_slug: '  ' })).toEqual({ ok: false, reason: 'no_slug' })
    expect(flyerState({ ...open, public_landing_enabled: false })).toEqual({ ok: false, reason: 'landing_off' })
    expect(flyerState({ ...open, public_catalog_enabled: null })).toEqual({ ok: false, reason: 'catalog_off' })
  })
})

describe('the address the QR opens', () => {
  it('the app address; a local or missing one falls back to production', () => {
    expect(flyerBaseUrl('https://app.soljewelrysuite.com/')).toBe('https://app.soljewelrysuite.com')
    expect(flyerBaseUrl('https://pawn-three.vercel.app')).toBe('https://pawn-three.vercel.app')
    expect(flyerBaseUrl('http://localhost:3060')).toBe(FLYER_PRODUCTION_URL)
    expect(flyerBaseUrl('http://127.0.0.1:3060')).toBe(FLYER_PRODUCTION_URL)
    expect(flyerBaseUrl(undefined)).toBe(FLYER_PRODUCTION_URL)
    expect(flyerBaseUrl('not a url')).toBe(FLYER_PRODUCTION_URL)
  })
  it('the catalog of the slug, and the short form printed in the pill', () => {
    const url = flyerStoreUrl('https://app.soljewelrysuite.com', 'eddys')
    expect(url).toBe('https://app.soljewelrysuite.com/s/eddys/catalog')
    expect(flyerShortAddress(url)).toBe('app.soljewelrysuite.com/s/eddys/catalog')
  })
})

describe('the page address', () => {
  it('layout and language from the query, else portrait and the person own language', () => {
    expect(parseFlyerLayout('landscape')).toBe('landscape')
    expect(parseFlyerLayout('LANDSCAPE')).toBe('portrait')
    expect(parseFlyerLayout(undefined)).toBe('portrait')
    expect(parseFlyerLang('es', 'en')).toBe('es')
    expect(parseFlyerLang('fr', 'es')).toBe('es')
    expect(parseFlyerLang(['en'], 'es')).toBe('es')
    expect(flyerHref('landscape')).toBe('/pos/online-store/flyer?layout=landscape')
    expect(flyerHref('portrait', 'es')).toBe('/pos/online-store/flyer?layout=portrait&lang=es')
  })
})

describe('flyer text', () => {
  it('the tagline in that language, else the other, else the default', () => {
    expect(flyerTagline('es', { en: 'Gold', es: ' Oro ' }, 'D')).toBe('Oro')
    expect(flyerTagline('es', { en: 'Gold', es: '' }, 'D')).toBe('Gold')
    expect(flyerTagline('en', { en: null, es: undefined }, 'D')).toBe('D')
  })
  it('the address on one line, parts left out when empty', () => {
    expect(flyerAddressLine({ address: '123 Main St', city: 'Tampa', state: 'FL', zip: '33602' })).toBe('123 Main St, Tampa, FL 33602')
    expect(flyerAddressLine({ address: null, city: 'Tampa', state: 'FL', zip: null })).toBe('Tampa, FL')
    expect(flyerAddressLine({ address: ' ', city: null, state: null, zip: null })).toBeNull()
  })
})
