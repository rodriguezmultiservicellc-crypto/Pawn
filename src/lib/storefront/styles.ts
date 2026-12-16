/**
 * The website's style and color (patches/0256, 0257). Pure.
 *
 * The styles come from the catalog Tocoloro publishes, cached in
 * storefront_styles / storefront_style_colors (patches/0257) and read by
 * `loadStyleOptions(tenantId)` (styles-server.ts), which builds the list with
 * `buildStyleOptions` below. There is no fixed list in code: a new style
 * appears on the next catalog refresh. The database decides (trigger
 * trg_storefront_sites_style_in_catalog: a NEW or CHANGED pair must be a live
 * pair of the catalog; `storefront_style_unknown` otherwise); `isStylePair`
 * is only the screen's and the action's pre-check over the loaded list.
 * (The database column of the color is `style_variation`; the API and this
 * code call it `color`, as Tocoloro does.)
 *
 * Premium = a style with a price in Sol's admin (`billing_addon_prices`
 * 'style:<slug>', amount > 0). No price row = included, EXCEPT a style the
 * catalog hints as premium: it is not offered until Sol's admin prices it
 * (never given away by accident). A removed style / color is kept for the
 * sites already on it (it still shows as their current one, and still bills)
 * but is never offered again.
 */

import { amountToCents } from '@/lib/saas/addon-money'

export type StyleColorOption = {
  slug: string
  nameEn: string
  nameEs: string | null
  /** [background, accent] for the two-color swatch. */
  swatch: readonly [string, string]
  removed: boolean
}

export type StyleOption = {
  slug: string
  nameEn: string
  nameEs: string | null
  descriptionEn: string | null
  descriptionEs: string | null
  previewImageUrl: string | null
  demoUrl: string | null
  removed: boolean
  /** Sol's MONTHLY price of the style in cents; null = no price row (included). */
  priceMonthlyCents: number | null
  /** Priced above 0 — the "+$X/month" badge. */
  premium: boolean
  /** May be chosen now: live, and not a premium-hinted style Sol has not priced. */
  offered: boolean
  colors: StyleColorOption[]
}

export type SiteStyle = { style: string; color: string }

/** A new website starts here; also the columns' defaults in 0256. */
export const DEFAULT_SITE_STYLE: SiteStyle = { style: 'luxe', color: 'noir' }

/** The live demos of every style (Tocoloro's page). */
export const STYLES_DEMO_URL = 'https://soljewelrysuite.com/storefronts'

/** A style or color slug — the CHECK of 0257 (SLUG_RE in style-catalog.ts). */
const SLUG_RE = /^[a-z0-9-]{1,40}$/

const isSlug = (v: unknown): v is string => typeof v === 'string' && SLUG_RE.test(v)

/** The billing code of a style's price (billing_addon_prices.code). */
export function styleAddonCode(style: string): string {
  return `style:${style}`
}

export type StyleRows = {
  styles: ReadonlyArray<{
    slug: string
    name_en: string
    name_es: string | null
    description_en: string | null
    description_es: string | null
    preview_image_url: string | null
    demo_url: string | null
    premium_hint: boolean
    sort: number
    removed_at: string | null
  }>
  colors: ReadonlyArray<{
    style_slug: string
    slug: string
    name_en: string
    name_es: string | null
    swatch: readonly string[]
    sort: number
    removed_at: string | null
  }>
  /** billing_addon_prices rows (only the `style:` ones are read here). */
  prices: ReadonlyArray<{ code: string; amount_monthly: number | string }>
  /** The pairs the shop's live sites are on: a removed style / color stays listed for them. */
  inUse: ReadonlyArray<SiteStyle>
}

/**
 * The style list a shop sees: every live style, plus a removed style (or
 * color) one of its sites is still on. Sorted by the catalog's order. A price
 * the database holds in part of a cent (refused by its CHECK) is read as "no
 * price" — and a premium-hinted style is then not offered.
 */
export function buildStyleOptions(rows: StyleRows): StyleOption[] {
  const usedStyles = new Set(rows.inUse.map((p) => p.style))
  const usedPairs = new Set(rows.inUse.map((p) => `${p.style}:${p.color}`))
  const price = new Map<string, number | null>()
  for (const p of rows.prices) price.set(p.code, amountToCents(p.amount_monthly))

  return [...rows.styles]
    .filter((s) => !s.removed_at || usedStyles.has(s.slug))
    .sort((a, b) => a.sort - b.sort || a.slug.localeCompare(b.slug))
    .map((s) => {
      const code = styleAddonCode(s.slug)
      const cents = price.has(code) ? (price.get(code) ?? null) : null
      const removed = !!s.removed_at
      const colors = rows.colors
        .filter((c) => c.style_slug === s.slug && (!c.removed_at || usedPairs.has(`${s.slug}:${c.slug}`)))
        .sort((a, b) => a.sort - b.sort || a.slug.localeCompare(b.slug))
        .map((c) => ({
          slug: c.slug,
          nameEn: c.name_en,
          nameEs: c.name_es,
          swatch: [c.swatch[0] ?? '#ffffff', c.swatch[1] ?? '#000000'] as const,
          removed: !!c.removed_at,
        }))
      return {
        slug: s.slug,
        nameEn: s.name_en,
        nameEs: s.name_es,
        descriptionEn: s.description_en,
        descriptionEs: s.description_es,
        previewImageUrl: s.preview_image_url,
        demoUrl: s.demo_url,
        removed,
        priceMonthlyCents: cents,
        premium: cents !== null && cents > 0,
        offered: !removed && !(s.premium_hint && cents === null) && colors.some((c) => !c.removed),
        colors,
      }
    })
}

/** `style` / `color` (untrusted) are a pair that may be CHOSEN now: an offered style and a live color of it. */
export function isStylePair(options: readonly StyleOption[], style: unknown, color: unknown): boolean {
  if (!isSlug(style) || !isSlug(color)) return false
  const s = options.find((o) => o.slug === style)
  return !!s && s.offered && s.colors.some((c) => c.slug === color && !c.removed)
}

/** The pair's SHAPE (two slugs), or null. Whether it may be chosen is `isStylePair` / the database. */
export function cleanSiteStyle(raw: unknown): SiteStyle | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return isSlug(r.style) && isSlug(r.color) ? { style: r.style, color: r.color } : null
}

/** A storefront_sites row's pair (column style_variation = color); the default when the row holds no pair. */
export function siteStyleOf(row: { style: string | null; style_variation: string | null } | null): SiteStyle {
  return cleanSiteStyle({ style: row?.style, color: row?.style_variation }) ?? DEFAULT_SITE_STYLE
}

/** The colors of a style in the list (removed ones only when a site is on them). */
export function colorsOf(options: readonly StyleOption[], style: string): readonly StyleColorOption[] {
  return options.find((o) => o.slug === style)?.colors ?? []
}

/** The name / description in the person's language (English when the catalog has no Spanish). */
export function styleName(o: { nameEn: string; nameEs: string | null }, lang: 'en' | 'es'): string {
  return lang === 'es' && o.nameEs ? o.nameEs : o.nameEn
}

export function styleDescription(o: StyleOption, lang: 'en' | 'es'): string | null {
  return lang === 'es' && o.descriptionEs ? o.descriptionEs : o.descriptionEn
}

/** The first pair a new website may take: the default when it is offered, else the first offered style's first live color. */
export function firstOfferedStyle(options: readonly StyleOption[]): SiteStyle | null {
  if (isStylePair(options, DEFAULT_SITE_STYLE.style, DEFAULT_SITE_STYLE.color)) return DEFAULT_SITE_STYLE
  for (const o of options) {
    if (!o.offered) continue
    const c = o.colors.find((x) => !x.removed)
    if (c) return { style: o.slug, color: c.slug }
  }
  return null
}
