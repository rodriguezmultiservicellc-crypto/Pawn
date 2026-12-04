import { z } from 'zod'
import {
  TAX_EXEMPT_CERTIFICATE_MAX,
  TAX_EXEMPT_REASONS,
  type SaleTaxMode,
  type TaxExemptReason,
  type TaxExemption,
} from '@/lib/pos/sales-tax'
import { envelopeNumberSchema } from './envelope'

/**
 * POS Zod schemas — register sessions, sales, sale items, sale payments,
 * returns, layaways, layaway payments, terminal pairing.
 *
 * FormData arrives as strings. Preprocessors normalize empty strings to null
 * and coerce numerics. Money fields use z.coerce.number() but the action
 * layer rounds via lib/pos/cart.ts (r4) before persistence. numeric(18,4)
 * columns accept JS numbers fine for the precision we need.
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
    z.string().min(1).max(2000).nullable().optional(),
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

const requiredDecimalNonNeg = z
  .preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? 0 : v),
    z.coerce.number().nonnegative().finite(),
  )

const requiredDecimalPositive = z
  .preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.coerce.number().positive().finite(),
  )

const optionalUuid = z
  .preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().uuid().nullable().optional(),
  )
  .transform((v) => (v === '' || v == null ? null : v))

const boolFromForm = z.preprocess((v) => {
  if (v === 'on' || v === 'true' || v === '1' || v === true) return true
  if (v === '' || v == null || v === 'false' || v === '0') return false
  return v
}, z.boolean())

/**
 * Tenders that can be taken directly. 'store_credit' is deliberately absent:
 * a store-credit payment has to debit the customer's balance in the same
 * transaction as the sale_payments row, which only
 * store_credit_redeem_on_sale() (patches/0053) does. Letting it through here
 * would let the POS record a payment against credit nobody was charged for.
 */
// 'transfer' (Zelle, Cash App… — patches/0196): money sent to the shop's
// account; the drawer and the register close already count it.
export const paymentMethodSchema = z.enum(['cash', 'card', 'check', 'transfer', 'other'])

/**
 * How a refund goes back to the customer. Store credit IS allowed here —
 * it creates credit rather than spending it, and the return action requires
 * an identified customer before offering it.
 */
export const refundMethodSchema = z.enum([
  'cash',
  'card',
  'check',
  'other',
  'store_credit',
])

// ── Register session ────────────────────────────────────────────────────────

export const openRegisterSchema = z.object({
  // Which drawer (patches/0189).
  register_id: z.string().uuid(),
  opening_cash: requiredDecimalNonNeg.default(0),
  notes: optionalTrimmedString,
})
export type OpenRegisterInput = z.infer<typeof openRegisterSchema>

/**
 * The register close (patches/0189). The cash is the total typed, or the
 * denomination count (the server adds it up again); the other payment types
 * are what the clerk counted / the reader's batch says. Expected amounts are
 * never taken from the browser.
 */
export const closeRegisterSchema = z.object({
  session_id: z.string().uuid(),
  closing_cash_counted: requiredDecimalNonNeg.default(0),
  /** JSON {"0.01": qty, …}; empty = the cash was typed as a total. */
  denominations: z.string().max(2000).optional().nullable(),
  counted_card: requiredDecimalNonNeg.default(0),
  counted_check: requiredDecimalNonNeg.default(0),
  counted_transfer: requiredDecimalNonNeg.default(0),
  counted_other: requiredDecimalNonNeg.default(0),
  /** Cash left in the drawer for tomorrow; the rest goes to the bank. */
  closing_float: requiredDecimalNonNeg.default(0),
  notes: optionalTrimmedString,
})
export type CloseRegisterInput = z.infer<typeof closeRegisterSchema>

// ── Sale items (per row, used by saleCreateSchema) ──────────────────────────

export const saleItemSchema = z.object({
  inventory_item_id: optionalUuid,
  description: z.string().trim().min(1, 'too_short').max(500),
  quantity: requiredDecimalPositive.default(1),
  unit_price: requiredDecimalNonNeg.default(0),
  line_discount: requiredDecimalNonNeg.default(0),
  position: z.coerce.number().int().min(0).default(0),
})
export type SaleItemInput = z.infer<typeof saleItemSchema>

export const saleItemsArraySchema = z
  .array(saleItemSchema)
  .min(1, 'at_least_one_item')
  .max(200)

// ── Create sale ─────────────────────────────────────────────────────────────

/**
 * How a sale is taxed (sale_create p_tax_mode, patches/0095): 'shop' = by the
 * shop's own tax lines, per-item caps included; 'flat' = tax_rate on the
 * whole sale. Absent → 'flat', what every sale was before 0095.
 * 'exempt' (patches/0097) = no tax; the sale keeps the reason.
 */
const taxModeSchema = z.preprocess(
  (v) => (v == null || v === '' ? 'flat' : v),
  z.enum(['flat', 'shop', 'exempt']),
)

/** The exemption of a tax-exempt sale. Both absent unless tax_mode = 'exempt'. */
const taxExemptFields = {
  tax_exempt_reason: z.preprocess(
    (v) => (v == null || (typeof v === 'string' && v.trim() === '') ? null : v),
    z.enum(TAX_EXEMPT_REASONS).nullable(),
  ),
  tax_exempt_certificate: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null),
    z.string().max(TAX_EXEMPT_CERTIFICATE_MAX).nullable(),
  ),
}

/** An exempt sale names its reason; any other sale carries no exemption. */
function exemptionMatchesMode(v: {
  tax_mode: SaleTaxMode
  tax_exempt_reason: string | null
  tax_exempt_certificate: string | null
}): boolean {
  return v.tax_mode === 'exempt'
    ? v.tax_exempt_reason != null
    : v.tax_exempt_reason == null && v.tax_exempt_certificate == null
}

/** The exemption to send to sale_create, or null for a taxed sale. */
export function taxExemptionOf(v: {
  tax_mode: SaleTaxMode
  tax_exempt_reason: TaxExemptReason | null
  tax_exempt_certificate: string | null
}): TaxExemption | null {
  return v.tax_mode === 'exempt' && v.tax_exempt_reason
    ? { reason: v.tax_exempt_reason, certificate: v.tax_exempt_certificate }
    : null
}

export const saleCreateSchema = z.object({
  customer_id: optionalUuid,
  tax_mode: taxModeSchema,
  ...taxExemptFields,
  // Decimal fraction; e.g. 0.0825 = 8.25%.
  tax_rate: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? 0 : v),
      z.coerce.number().min(0).max(1).finite(),
    )
    .default(0),
  discount_amount: requiredDecimalNonNeg.default(0),
  notes: optionalTrimmedString,
  items: saleItemsArraySchema,
}).refine(exemptionMatchesMode, { path: ['tax_exempt_reason'], message: 'tax_exempt_reason' })
export type SaleCreateInput = z.infer<typeof saleCreateSchema>

// ── Sale payment ────────────────────────────────────────────────────────────

export const saleAddPaymentSchema = z.object({
  sale_id: z.string().uuid(),
  amount: requiredDecimalPositive,
  payment_method: paymentMethodSchema.default('cash'),
  reader_id: optionalTrimmedString,
  notes: optionalTrimmedString,
})
export type SaleAddPaymentInput = z.infer<typeof saleAddPaymentSchema>

// ── Sale void ───────────────────────────────────────────────────────────────

export const saleVoidSchema = z.object({
  sale_id: z.string().uuid(),
  reason: z.string().trim().min(10, 'too_short').max(2000),
})
export type SaleVoidInput = z.infer<typeof saleVoidSchema>

// ── Return ──────────────────────────────────────────────────────────────────

export const returnLineSchema = z.object({
  sale_item_id: z.string().uuid(),
  quantity: requiredDecimalPositive,
  restock: boolFromForm.default(true),
})
export type ReturnLineInput = z.infer<typeof returnLineSchema>

export const returnCreateSchema = z.object({
  sale_id: z.string().uuid(),
  reason: z.string().trim().min(10, 'too_short').max(2000),
  refund_method: refundMethodSchema.default('cash'),
  items: z.array(returnLineSchema).min(1, 'at_least_one_item').max(200),
})
export type ReturnCreateInput = z.infer<typeof returnCreateSchema>

// ── Layaway create (pairs with sale_kind='layaway' creation) ────────────────

export const layawayScheduleKindSchema = z.enum([
  'weekly',
  'biweekly',
  'monthly',
  'custom',
])

export const layawayCreateSchema = z.object({
  // The envelope number (patches/0181); the counter action requires one.
  tracking_number: envelopeNumberSchema.optional(),
  // Layaway requires an identified customer.
  customer_id: z.string().uuid('invalid_customer'),
  tax_mode: taxModeSchema,
  ...taxExemptFields,
  tax_rate: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? 0 : v),
      z.coerce.number().min(0).max(1).finite(),
    )
    .default(0),
  discount_amount: requiredDecimalNonNeg.default(0),
  schedule_kind: layawayScheduleKindSchema.default('weekly'),
  down_payment: requiredDecimalNonNeg.default(0),
  down_payment_method: paymentMethodSchema.default('cash'),
  first_payment_due: optionalDate,
  final_due_date: optionalDate,
  cancellation_fee_pct: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? 0 : v),
      z.coerce.number().min(0).max(1).finite(),
    )
    .default(0),
  notes: optionalTrimmedString,
  // The saved terms (patches/0093) the clerk picked; absent under "Custom".
  // Audit trail only — the layaway keeps its own dates, down payment and fee.
  layaway_term_id: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().uuid().nullable().optional(),
  ),
  items: saleItemsArraySchema,
}).refine(exemptionMatchesMode, { path: ['tax_exempt_reason'], message: 'tax_exempt_reason' })
export type LayawayCreateInput = z.infer<typeof layawayCreateSchema>

// ── Layaway payment ─────────────────────────────────────────────────────────

export const layawayAddPaymentSchema = z.object({
  layaway_id: z.string().uuid(),
  amount: requiredDecimalPositive,
  payment_method: paymentMethodSchema.default('cash'),
  reader_id: optionalTrimmedString,
  notes: optionalTrimmedString,
})
export type LayawayAddPaymentInput = z.infer<typeof layawayAddPaymentSchema>

/** Several layaways of one customer, one tender (patches/0163). */
export const LAYAWAY_PAY_TOGETHER_MAX = 20
export const layawayPayTogetherSchema = z.object({
  customer_id: z.string().uuid(),
  payment_method: paymentMethodSchema,
  notes: optionalTrimmedString,
  lines: z
    .array(z.object({ layaway_id: z.string().uuid(), amount: requiredDecimalPositive }))
    .min(1)
    .max(LAYAWAY_PAY_TOGETHER_MAX)
    .refine((ls) => new Set(ls.map((l) => l.layaway_id)).size === ls.length, 'duplicate_layaway'),
})
export type LayawayPayTogetherInput = z.input<typeof layawayPayTogetherSchema>

// ── Layaway cancel ──────────────────────────────────────────────────────────

export const layawayCancelSchema = z.object({
  layaway_id: z.string().uuid(),
  reason: z.string().trim().min(10, 'too_short').max(2000),
  restock_items: boolFromForm.default(true),
})
export type LayawayCancelInput = z.infer<typeof layawayCancelSchema>

// ── Stripe Terminal pairing (stub) ──────────────────────────────────────────

export const terminalReaderConnectSchema = z.object({
  reader_id: z.string().trim().min(1, 'too_short').max(200),
})
export type TerminalReaderConnectInput = z.infer<
  typeof terminalReaderConnectSchema
>
