import { checkInventoryPurity, keepInventoryPurity } from './purity'
import { z } from 'zod'

/**
 * Inventory Zod schemas — items, photos, stones.
 */

// Empty-after-trim must become null BEFORE the inner schema, otherwise
// .min(1) rejects untouched optional fields.
const optionalTrimmedString = z
  .preprocess(
    (v) => {
      if (typeof v !== 'string') return v
      const trimmed = v.trim()
      return trimmed === '' ? null : trimmed
    },
    z.string().min(1).max(500).nullable().optional(),
  )
  .transform((v) => v ?? null)

const optionalDate = z
  .preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date')
      .nullable()
      .optional(),
  )
  .transform((v) => (v === '' || v == null ? null : v))

const optionalDecimal = z
  .preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.coerce
      .number()
      .nonnegative()
      .finite()
      .nullable()
      .optional(),
  )
  .transform((v) => (v === null || v === undefined ? null : v))

const requiredDecimalNonNeg = z
  .preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? 0 : v),
    z.coerce.number().nonnegative().finite(),
  )

export const inventoryCategorySchema = z.enum([
  'ring',
  'necklace',
  'bracelet',
  'earrings',
  'pendant',
  'chain',
  'watch',
  'coin',
  'bullion',
  'loose_stone',
  'electronics',
  'tool',
  'instrument',
  'firearm',
  'other',
])

export const inventorySourceSchema = z.enum([
  'pawn_forfeit',
  'bought',
  'consigned',
  'new_stock',
  'repair_excess',
  'abandoned_repair',
])

export const inventoryStatusSchema = z.enum([
  'available',
  'held',
  'sold',
  'scrapped',
  'transferred',
  'returned',
  // Only a repair part moves an item here (DB guard, patches/0130); the
  // edit form may send it back unchanged.
  'used_in_repair',
])

export const metalTypeSchema = z.enum([
  'gold',
  'silver',
  'platinum',
  'palladium',
  'rose_gold',
  'white_gold',
  'tungsten',
  'titanium',
  'stainless_steel',
  'mixed',
  'none',
  'other',
])

/** patches/0067 */
export const inventoryConditionSchema = z.enum(['new', 'used', 'restored', 'vintage', 'antique'])
export const inventoryCoatingSchema = z.enum(['none', 'gold_plated', 'gold_filled', 'vermeil', 'pvd'])

export const inventoryLocationSchema = z.enum([
  'case',
  'safe',
  'vault',
  'display',
  'workshop',
  'offsite',
  'transfer',
])

const tagsSchema = z
  .preprocess(
    (v) => {
      if (Array.isArray(v)) return v
      if (typeof v === 'string') {
        return v
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.length > 0)
      }
      return []
    },
    z.array(z.string().min(1).max(40)).max(20),
  )
  .default([])

const optionalUuid = z
  .preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().uuid().nullable().optional(),
  )
  .transform((v) => (v == null ? null : v))

/** Commission as a FRACTION (0.2 = shop keeps 20%), matching the column. */
const optionalCommissionFraction = z
  .preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.coerce.number().min(0).max(1).finite().nullable().optional(),
  )
  .transform((v) => (v == null ? null : v))

/**
 * An https link on one social network's own site (patches/0167 — the same
 * rule is a CHECK there). A link pasted without "https://" gets it.
 */
export function socialLinkHost(url: string, site: 'tiktok.com' | 'instagram.com'): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return false
  }
  const host = u.hostname.toLowerCase()
  return u.protocol === 'https:' && !u.username && !u.port && (host === site || host.endsWith(`.${site}`))
}

function optionalSocialLink(site: 'tiktok.com' | 'instagram.com') {
  return z
    .preprocess(
      (v) => {
        if (typeof v !== 'string') return v
        const s = v.trim()
        if (s === '') return null
        return /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`
      },
      z
        .string()
        .max(500)
        .refine((s) => !/\s/.test(s) && socialLinkHost(s, site), 'invalid_social_link')
        .nullable()
        .optional(),
    )
    .transform((v) => v ?? null)
}

const inventoryItemBaseSchema = z.object({
  // Optional — when blank, the BEFORE INSERT trigger assigns the next
  // per-tenant SKU. When provided, must be unique within the tenant.
  sku: optionalTrimmedString,

  description: z.string().trim().min(1, 'required').max(500),
  category: inventoryCategorySchema.default('other'),
  brand: optionalTrimmedString,
  model: optionalTrimmedString,
  serial_number: optionalTrimmedString,

  metal: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      metalTypeSchema.nullable().optional(),
    )
    .transform((v) => v ?? null),
  karat: optionalTrimmedString,
  weight_grams: optionalDecimal,
  weight_dwt: optionalDecimal,

  // ── patches/0067 (brief Phase 4.2) ────────────────────────────────────
  condition: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      inventoryConditionSchema.nullable().optional(),
    )
    .transform((v) => v ?? null),
  // Not 'none' ⇒ not solid metal ⇒ no melt value anywhere.
  coating: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? 'none' : v),
      inventoryCoatingSchema,
    )
    .default('none'),
  finish: optionalTrimmedString,
  /** patches/0090 — ring size or chain/bracelet length, free text. */
  jewelry_size: optionalTrimmedString,
  shelf_location: optionalTrimmedString,
  legacy_code: optionalTrimmedString,
  wholesale_price: optionalDecimal,

  cost_basis: requiredDecimalNonNeg.default(0),
  list_price: optionalDecimal,

  source: inventorySourceSchema,
  source_vendor: optionalTrimmedString,
  acquired_at: z
    .preprocess(
      (v) =>
        typeof v === 'string' && v.trim() === ''
          ? new Date().toISOString().slice(0, 10)
          : v,
      z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date'),
    ),
  acquired_cost: optionalDecimal,

  hold_until: optionalDate,

  location: inventoryLocationSchema.default('case'),
  status: inventoryStatusSchema.default('available'),

  notes: optionalTrimmedString,
  staff_memo: optionalTrimmedString,
  tags: tagsSchema,
  /** patches/0221 — shown on the online store only. Line breaks kept. */
  online_description: z
    .preprocess(
      (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v),
      z.string().max(5000, 'too_long').nullable().optional(),
    ),

  // patches/0167 — the post / video showing this piece.
  tiktok_url: optionalSocialLink('tiktok.com'),
  instagram_url: optionalSocialLink('instagram.com'),

  is_hidden_from_catalog: z
    .preprocess((v) => v === 'on' || v === true || v === 'true', z.boolean())
    .default(false),
  /** May go on layaway from a live sale (patches/0170). */
  layaway_allowed: z
    .preprocess((v) => v === 'on' || v === true || v === 'true', z.boolean())
    .default(false),

  // ── Consignment (patches/0054). Only meaningful when source='consigned'.
  consignor_id: optionalUuid,
  consignment_commission_pct: optionalCommissionFraction,
  consignment_min_price: optionalDecimal,
  consignment_expires_on: optionalDate,
})

/**
 * Keep consignment fields coherent BEFORE they reach the database, so the
 * clerk gets a translated field error instead of the
 * inventory_items_consignment_coherent CHECK violation.
 *
 *   consigned source ⇒ a consignor and a commission are required
 *   any other source ⇒ consignment fields are cleared, not silently kept
 *
 * The clear matters: switching an item from 'consigned' to 'bought' without
 * it would leave the shop accruing a payable on goods it now owns.
 */
type ConsignmentShape = {
  source: string
  consignor_id: string | null
  consignment_commission_pct: number | null
  consignment_min_price: number | null
  consignment_expires_on: string | null
}

function checkConsignment(val: ConsignmentShape, ctx: z.RefinementCtx): void {
  if (val.source !== 'consigned') return
  if (!val.consignor_id) {
    ctx.addIssue({
      code: 'custom',
      path: ['consignor_id'],
      message: 'consignor_required',
    })
  }
  if (val.consignment_commission_pct == null) {
    ctx.addIssue({
      code: 'custom',
      path: ['consignment_commission_pct'],
      message: 'commission_required',
    })
  }
}

function clearConsignment<T extends ConsignmentShape>(val: T): T {
  if (val.source === 'consigned') return val
  return {
    ...val,
    consignor_id: null,
    consignment_commission_pct: null,
    consignment_min_price: null,
    consignment_expires_on: null,
  }
}

export const inventoryItemCreateSchema = inventoryItemBaseSchema
  .superRefine(checkConsignment)
  .superRefine(checkInventoryPurity)
  .transform(clearConsignment)
  .transform(keepInventoryPurity)

export const inventoryItemUpdateSchema = inventoryItemBaseSchema
  .extend({
    id: z.string().uuid(),
    sale_price: optionalDecimal,
  })
  .superRefine(checkConsignment)
  .superRefine(checkInventoryPurity)
  .transform(clearConsignment)
  .transform(keepInventoryPurity)

export type InventoryItemCreateInput = z.infer<typeof inventoryItemCreateSchema>
export type InventoryItemUpdateInput = z.infer<typeof inventoryItemUpdateSchema>

export const ALLOWED_PHOTO_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
] as const

export const MAX_PHOTO_BYTES = 8 * 1024 * 1024 // 8 MB

export const inventoryStoneSchema = z.object({
  // Tag for client-side keying; ignored on insert/update server-side.
  client_id: z.string().optional(),
  // Server-side id when editing existing rows.
  id: z.string().uuid().optional(),
  count: z.coerce.number().int().min(1).max(999).default(1),
  stone_type: optionalTrimmedString,
  cut: optionalTrimmedString,
  carat: optionalDecimal,
  is_total_carat: z.coerce.boolean().default(false),
  color: optionalTrimmedString,
  clarity: optionalTrimmedString,
  // patches/0285: the report NUMBER, its lab and its details (the CHECK
  // holds the same lengths).
  certificate: optionalTrimmedString.refine((s) => s == null || s.length <= 60),
  certificate_lab: optionalTrimmedString.refine((s) => s == null || s.length <= 40),
  certificate_details: z
    .preprocess(
      (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v),
      z.string().max(2000).nullable().optional(),
    )
    .transform((v) => v ?? null),
  position: z.coerce.number().int().min(0).default(0),
  notes: optionalTrimmedString,
})

export const inventoryStonesArraySchema = z.array(inventoryStoneSchema).max(50)

export type InventoryStoneInput = z.infer<typeof inventoryStoneSchema>

export const setPrimaryPhotoSchema = z.object({
  photo_id: z.string().uuid(),
})
