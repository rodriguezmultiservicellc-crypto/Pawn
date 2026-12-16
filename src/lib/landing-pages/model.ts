import { z } from 'zod'

/**
 * Landing pages registry (patches/0173): every public URL Sol Jewelry Suite hands
 * out. Platform-wide rows (no shop) or one shop's. The category list is ALSO
 * a CHECK in 0173 — change both. A shop's own store pages are NOT stored:
 * `shopPublicPages` lists them from the shop's settings.
 */

export const LANDING_CATEGORIES = ['marketing', 'account', 'portal', 'shop', 'other'] as const
export type LandingCategory = (typeof LANDING_CATEGORIES)[number]

export const landingPageInputSchema = z.object({
  label: z.string().trim().min(1).max(120),
  url: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((v) => /^(https?:\/\/\S+|\/\S*)$/i.test(v), { message: 'url' }),
  category: z.enum(LANDING_CATEGORIES),
  tenant_id: z.uuid().nullish().transform((v) => v ?? null),
  description: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v) => (v ? v : null)),
  sort_order: z.coerce.number().int().min(-100000).max(100000),
  is_active: z.boolean(),
})
export type LandingPageInput = z.input<typeof landingPageInputSchema>

export type ShopForPages = {
  id: string
  name: string
  dba: string | null
  public_slug: string | null
  public_landing_enabled: boolean
  public_catalog_enabled: boolean
  has_retail: boolean
  is_active: boolean
  custom_domain: string | null
  custom_domain_verified_at: string | null
}

export type ShopPublicPage = { kind: 'landing' | 'catalog' | 'policies' | 'domain'; url: string; live: boolean }

/**
 * A shop's public pages as the /s/<slug> routes serve them: every one needs
 * an active shop with its landing on (the public_tenants view, 0072); the
 * catalog also needs retail + the catalog switch; the own domain counts
 * once verified.
 */
export function shopPublicPages(s: ShopForPages): ShopPublicPage[] {
  const pages: ShopPublicPage[] = []
  const site = s.is_active && s.public_landing_enabled
  if (s.public_slug) {
    const base = `/s/${s.public_slug}`
    pages.push({ kind: 'landing', url: base, live: site })
    pages.push({ kind: 'catalog', url: `${base}/catalog`, live: site && s.has_retail && s.public_catalog_enabled })
    pages.push({ kind: 'policies', url: `${base}/policies`, live: site })
  }
  if (s.custom_domain) {
    pages.push({ kind: 'domain', url: `https://${s.custom_domain}`, live: site && !!s.custom_domain_verified_at })
  }
  return pages
}
