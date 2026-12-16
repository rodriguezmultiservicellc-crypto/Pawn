/**
 * The website's style and color (patches/0256): the store styles the website
 * builder (Tocoloro) draws, each in three colors. Pure.
 *
 * The database no longer has a fixed list (patches/0257): a site's pair must be
 * a live pair of the catalog cached from Tocoloro (storefront_styles /
 * storefront_style_colors, trigger trg_storefront_sites_style_in_catalog),
 * seeded with these same 9 — styles.test.ts checks the seed. Until this file
 * reads the catalog (plan task 4), a new style is added here AND appears in
 * the catalog. (The database column of the color is `style_variation`; the
 * API and this code call it `color`, as Tocoloro does.) The website ignores a
 * pair it does not know (it keeps its look).
 *
 * The swatch is the color's own background and accent, as the builder
 * paints them — display only on Settings.
 */

export type StyleColor = {
  key: string
  /** [background, accent] for the two-color swatch. */
  swatch: readonly [string, string]
}

export type SiteStyleDef = {
  key: string
  colors: readonly StyleColor[]
}

export const SITE_STYLES = [
  {
    key: 'luxe',
    colors: [
      { key: 'noir', swatch: ['#0b0a09', '#c8a35a'] },
      { key: 'ivory', swatch: ['#f7f3ec', '#9c7733'] },
      { key: 'emerald', swatch: ['#0c1f19', '#c9a45c'] },
    ],
  },
  {
    key: 'modern',
    colors: [
      { key: 'white', swatch: ['#ffffff', '#0c0a09'] },
      { key: 'sand', swatch: ['#faf6f0', '#b5532d'] },
      { key: 'mist', swatch: ['#f7f9fb', '#2b5fd9'] },
    ],
  },
  {
    key: 'deals',
    colors: [
      { key: 'classic', swatch: ['#ffd400', '#e10600'] },
      { key: 'royal', swatch: ['#1747d4', '#ffd400'] },
      { key: 'green', swatch: ['#0f8a3c', '#ffd400'] },
    ],
  },
] as const satisfies readonly SiteStyleDef[]

export type SiteStyleKey = (typeof SITE_STYLES)[number]['key']
export type SiteColorKey = (typeof SITE_STYLES)[number]['colors'][number]['key']
export type SiteStyle = { style: SiteStyleKey; color: SiteColorKey }

/** A new website starts here; also the columns' defaults in 0256. */
export const DEFAULT_SITE_STYLE: SiteStyle = { style: 'luxe', color: 'noir' }

/** The live demos of every style (Tocoloro's page). */
export const STYLES_DEMO_URL = 'https://soljewelrysuite.com/storefronts'

/** Every allowed pair — the CHECK in 0256 lists the same 9. */
export const STYLE_PAIRS: ReadonlyArray<readonly [SiteStyleKey, SiteColorKey]> = SITE_STYLES.flatMap((s) =>
  s.colors.map((c) => [s.key, c.key] as const),
)

/** `style` / `color` (untrusted) are one of the allowed pairs. */
export function isStylePair(style: unknown, color: unknown): boolean {
  return (
    typeof style === 'string' &&
    typeof color === 'string' &&
    STYLE_PAIRS.some(([s, c]) => s === style && c === color)
  )
}

/** The pair as given, or null when it is not one of the allowed pairs. */
export function cleanSiteStyle(raw: unknown): SiteStyle | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return isStylePair(r.style, r.color) ? { style: r.style as SiteStyleKey, color: r.color as SiteColorKey } : null
}

/** A storefront_sites row's pair; the default when the row holds something else. Always both set. */
export function siteStyleOf(row: { style: string | null; style_variation: string | null } | null): SiteStyle {
  return cleanSiteStyle({ style: row?.style, color: row?.style_variation }) ?? DEFAULT_SITE_STYLE
}

export function colorsOf(style: SiteStyleKey): readonly StyleColor[] {
  return SITE_STYLES.find((s) => s.key === style)?.colors ?? []
}
