/**
 * The QR flyer for the shop's free online store (Eddy, 2026-12-16): a
 * printable letter page that sends a phone to `/s/<slug>/catalog`. Pure —
 * the page and the dashboard both decide with these helpers.
 *
 * - Offered only while the online store is open to the public: retail on,
 *   a public slug, the public page AND the public catalog on — the same
 *   conditions the catalog page itself needs (`flyerState`).
 * - The QR opens the app's PUBLIC address (NEXT_PUBLIC_APP_URL). A local
 *   or preview address on a printed flyer would lead nowhere, so a localhost
 *   address falls back to production (`flyerBaseUrl`).
 * - Permission: `pos.sell` (managers + clerks: the people who sell online
 *   and print at the counter) — checked by the page and the buttons.
 */

import type { Language } from '@/lib/i18n/config'

/** Production: what a printed flyer opens when the app runs locally. */
export const FLYER_PRODUCTION_URL = 'https://app.soljewelrysuite.com'

export type FlyerLayout = 'portrait' | 'landscape'

export const FLYER_PATH = '/pos/online-store/flyer'

export type FlyerTenant = {
  has_retail: boolean | null
  public_slug: string | null
  public_landing_enabled: boolean | null
  public_catalog_enabled: boolean | null
}

export type FlyerState =
  | { ok: true; slug: string }
  | { ok: false; reason: 'no_retail' | 'no_slug' | 'landing_off' | 'catalog_off' }

/** Whether the shop's online store is open to the public (else why not). */
export function flyerState(t: FlyerTenant | null): FlyerState {
  if (!t?.has_retail) return { ok: false, reason: 'no_retail' }
  const slug = (t.public_slug ?? '').trim()
  if (!slug) return { ok: false, reason: 'no_slug' }
  if (!t.public_landing_enabled) return { ok: false, reason: 'landing_off' }
  if (!t.public_catalog_enabled) return { ok: false, reason: 'catalog_off' }
  return { ok: true, slug }
}

/** The public base address the QR opens: the app's own, never a local one. */
export function flyerBaseUrl(appUrl: string | null | undefined): string {
  const raw = (appUrl ?? '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(raw)) return FLYER_PRODUCTION_URL
  let host: string
  try {
    host = new URL(raw).hostname.toLowerCase()
  } catch {
    return FLYER_PRODUCTION_URL
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host === '0.0.0.0' || host.startsWith('127.') || host === '[::1]') {
    return FLYER_PRODUCTION_URL
  }
  return raw
}

/** The online store's catalog address, e.g. https://app.soljewelrysuite.com/s/eddys/catalog. */
export function flyerStoreUrl(base: string, slug: string): string {
  return `${base.replace(/\/+$/, '')}/s/${encodeURIComponent(slug)}/catalog`
}

/** The address as printed in the pill: no scheme, no trailing slash. */
export function flyerShortAddress(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/+$/, '')
}

export function parseFlyerLayout(v: string | string[] | undefined): FlyerLayout {
  return v === 'landscape' ? 'landscape' : 'portrait'
}

/** `?lang=` when it is a language, else the person's own screen language. */
export function parseFlyerLang(v: string | string[] | undefined, fallback: Language): Language {
  return v === 'en' || v === 'es' ? v : fallback
}

/** The flyer's own address for a layout + language. */
export function flyerHref(layout: FlyerLayout, lang?: Language): string {
  const q = new URLSearchParams({ layout })
  if (lang) q.set('lang', lang)
  return `${FLYER_PATH}?${q.toString()}`
}

/**
 * The subtitle: the store's tagline in that language (Settings → Online
 * store), else the other language's, else the jewelry default.
 */
export function flyerTagline(
  lang: Language,
  tagline: { en: string | null | undefined; es: string | null | undefined },
  fallback: string,
): string {
  const own = (lang === 'es' ? tagline.es : tagline.en)?.trim()
  if (own) return own
  const other = (lang === 'es' ? tagline.en : tagline.es)?.trim()
  return other || fallback
}

/** The shop's street address on one line ("123 Main St, Tampa, FL 33602"), or null. */
export function flyerAddressLine(a: {
  address: string | null
  city: string | null
  state: string | null
  zip: string | null
}): string | null {
  const cityLine = [a.city?.trim(), [a.state?.trim(), a.zip?.trim()].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  const line = [a.address?.trim(), cityLine].filter(Boolean).join(', ')
  return line || null
}
