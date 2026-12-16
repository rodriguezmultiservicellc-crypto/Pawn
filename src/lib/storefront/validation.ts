/**
 * What the Storefront API accepts (contract sections 3-4). Pure.
 *
 * Every limit is here, once: the route wrapper passes `read` / `write` to
 * storefront_authenticate(); the other numbers shape the schemas.
 * Everything is checked again by the database (storefront_quote,
 * storefront_reserve → online_order_reserve); this only answers a malformed
 * request early with the field.
 */

import { createHash } from 'node:crypto'
import { z, type ZodError } from 'zod'
import { Constants } from '@/types/database'

export const STOREFRONT_LIMITS = {
  /** Requests per token per minute. */
  read: 600,
  write: 30,
  itemsDefault: 50,
  itemsMax: 200,
  /** Pieces per order (online_order_reserve refuses more). */
  skusMax: 10,
  sitesPerShop: 5,
  tokensPerSite: 2,
} as const

/** The largest JSON body a write takes, in characters (route.ts readJson; the /developers page). */
export const STOREFRONT_BODY_MAX = 20_000

export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,100}$/

/** A money filter: digits, up to 4 decimals. Never a float, never an exponent. */
const moneyText = z.string().trim().regex(/^\d{1,12}(\.\d{1,4})?$/)
/** A moment with a time and a zone (ISO 8601). */
const momentText = z
  .string()
  .trim()
  .max(40)
  .refine((s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) && !Number.isNaN(Date.parse(s)))
const skuText = z.string().trim().min(1).max(64)
const trimmed = (max: number) => z.string().trim().min(1).max(max)
const stateCode = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/)
const postal = z.string().trim().regex(/^\d{5}(-\d{4})?$/)

export const itemsQuerySchema = z.object({
  category: z.enum(Constants.public.Enums.inventory_category).optional(),
  metal: z.enum(Constants.public.Enums.metal_type).optional(),
  q: z.string().max(100).optional(),
  min_price: moneyText.optional(),
  max_price: moneyText.optional(),
  updated_since: momentText.optional(),
  limit: z.coerce.number().int().min(1).max(STOREFRONT_LIMITS.itemsMax).default(STOREFRONT_LIMITS.itemsDefault),
  cursor: z.string().max(400).optional(),
  // No `lang`: pieces have no Spanish text. An unknown parameter (an old
  // site's `lang` included) is dropped by z.object, never refused.
})
export type ItemsQuery = z.output<typeof itemsQuerySchema>

export const storefrontQuoteSchema = z
  .object({
    // More than skusMax is answered too_many_items (422), not invalid.
    skus: z.array(skuText).min(1).max(50),
    fulfillment: z.enum(['pickup', 'ship']),
    ship_to: z.object({ state: stateCode, postal: postal.optional() }).nullable().optional(),
  })
  .refine((v) => v.fulfillment === 'pickup' || !!v.ship_to, { path: ['ship_to'], message: 'ship_to_required' })
export type StorefrontQuoteBody = z.output<typeof storefrontQuoteSchema>

export const storefrontCheckoutSchema = z
  .object({
    skus: z.array(skuText).min(1).max(50),
    contact: z.object({
      name: trimmed(120),
      email: z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(200)),
      phone: z.string().trim().max(40).nullable().optional().transform((v) => (v ? v : null)),
    }),
    language: z.enum(['en', 'es']).default('en'),
    fulfillment: z.enum(['pickup', 'ship']),
    address: z
      .object({
        line1: trimmed(200),
        line2: z.string().trim().max(200).nullable().optional().transform((v) => (v ? v : null)),
        city: trimmed(100),
        state: stateCode,
        postal,
      })
      .nullable()
      .optional(),
    payment: z.enum(['card', 'zelle']),
    return_url: z.string().trim().min(1).max(500),
  })
  .refine((v) => v.fulfillment === 'pickup' || !!v.address, { path: ['address'], message: 'address_required' })
export type StorefrontCheckoutBody = z.output<typeof storefrontCheckoutSchema>

/** PUT /webhook: the address only. Its RULE is checkWebhookUrl (bad_webhook_url, 400), not this shape. */
export const storefrontWebhookSchema = z.object({ url: z.string().max(2000) })

/**
 * POST / DELETE /wishlist (patches/0277): the piece and the shopper — an
 * email and/or a phone (at least one; the database normalizes and checks
 * them again). name / language only matter for a shopper who is not a
 * customer yet.
 */
export const storefrontWishSchema = z
  .object({
    sku: skuText,
    email: z.string().trim().max(254).email().optional(),
    phone: z.string().trim().max(30).regex(/^[0-9+().\s-]*$/).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    language: z.enum(['en', 'es']).optional(),
  })
  .strict()
  .refine((b) => !!b.email || (b.phone ?? '').replace(/\D/g, '').length >= 10, { path: ['email'] })
export type StorefrontWishBody = z.output<typeof storefrontWishSchema>
export type StorefrontWebhookBody = z.output<typeof storefrontWebhookSchema>

/**
 * PUT /site (T-3): the shape only — every key required, product_page may be
 * null. Its RULE is cleanSiteAddresses (bad_site, 422, with the field).
 */
export const storefrontSiteSchema = z.object({
  hosts: z.array(z.string().max(300)).max(20),
  order_page: z.string().max(1000),
  product_page: z.string().max(1000).nullable(),
})
export type StorefrontSiteBody = z.output<typeof storefrontSiteSchema>

/** The first field a refused body got wrong, for the `field` of `invalid`. */
export function firstIssueField(err: ZodError): string {
  const path = err.issues[0]?.path ?? []
  return path.length ? path.join('.') : 'body'
}

/** Trimmed, first occurrence kept, in the order given. */
export function uniqueSkus(skus: readonly string[]): string[] {
  const out: string[] = []
  for (const s of skus) {
    const t = s.trim()
    if (t && !out.includes(t)) out.push(t)
  }
  return out
}

/** JSON with sorted keys: the same body always reads the same. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonicalJson(x === undefined ? null : x)).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v ?? null)
}

/** SHA-256 (hex) of the parsed body — what an Idempotency-Key is matched on. */
export function requestFingerprint(body: unknown): string {
  return createHash('sha256').update(canonicalJson(body), 'utf8').digest('hex')
}
