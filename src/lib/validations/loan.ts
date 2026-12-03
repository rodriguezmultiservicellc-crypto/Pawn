import { z } from 'zod'
import {
  inventoryCategorySchema,
  metalTypeSchema,
} from './inventory'
import { MAX_EXTENSION_PERIODS, MAX_FREE_DAYS } from '@/lib/pawn/math'
import { JEWELRY_GENDERS } from '@/lib/pawn/item-description'
import { MAX_STONES, normalizeStones } from '@/lib/pawn/stones'
import { isValidPurity } from '@/lib/spot-prices/purity'

/**
 * Pawn-loan Zod schemas — intake, payment (which may extend), forfeit, void.
 *
 * FormData arrives as strings. Preprocessors normalize empty strings to
 * null and coerce numerics. Money fields use z.coerce.number() but we
 * never store the result as a float on the wire — `numeric(18,4)` columns
 * accept JS numbers fine for the precision we need here, and lib/pawn/math
 * does the actual decimal-safe arithmetic with explicit 4dp rounding.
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
    z.coerce.number().nonnegative().finite().nullable().optional(),
  )
  .transform((v) => (v === null || v === undefined ? null : v))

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

const optionalKarat = z
  .preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    // Karats or parts per thousand; which one, and its range, is checked
    // against the metal on the whole item (isValidPurity).
    z.coerce.number().min(0).max(999.9).nullable().optional(),
  )
  .transform((v) => (v === null || v === undefined ? null : v))

export const paymentMethodSchema = z.enum(['cash', 'card', 'check', 'other'])

// ── Collateral item (per row, used by loanCreateSchema) ────────────────────

export const collateralItemSchema = z.object({
  description: z.string().trim().min(2, 'too_short').max(500),
  category: inventoryCategorySchema.default('other'),
  // Slug snapshots from the per-row pawn_intake_categories picker
  // (patches/0040). Plain text so a later rename of the category row
  // doesn't mutate historical items. Voice intake / watch typeahead
  // / pristine new rows default to 'general' (no sub).
  pawn_category_slug: z
    .preprocess(
      (v) => {
        if (typeof v !== 'string') return v
        const trimmed = v.trim()
        return trimmed === '' ? null : trimmed
      },
      z.string().min(1).max(120).nullable().optional(),
    )
    .transform((v) => v ?? null),
  pawn_subcategory_slug: z
    .preprocess(
      (v) => {
        if (typeof v !== 'string') return v
        const trimmed = v.trim()
        return trimmed === '' ? null : trimmed
      },
      z.string().min(1).max(120).nullable().optional(),
    )
    .transform((v) => v ?? null),
  // Select placeholder option ("—") sends "". Empty must become null
  // BEFORE the enum runs, otherwise z.enum().optional().nullable()
  // rejects "" and the row never validates. Same pattern as
  // inventory.metal.
  metal_type: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      metalTypeSchema.nullable().optional(),
    )
    .transform((v) => v ?? null),
  karat: optionalKarat,
  weight_grams: optionalDecimal,
  // Surface coating (patches/0067). Not 'none' ⇒ excluded from melt /
  // suggested loan. Blank (non-jewelry rows never render the select) ⇒
  // 'none'.
  coating: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? 'none' : v ?? 'none'),
      z.enum(['none', 'gold_plated', 'gold_filled', 'vermeil', 'pvd']),
    )
    .default('none'),
  // Free-text size (rings) or length (chains/bracelets). Jewelry-only.
  // patches/0042. Empty string normalizes to null via
  // optionalTrimmedString.
  jewelry_size: optionalTrimmedString,
  // ── FS 539.001(8)(b)(2) item description fields (patches/0043) ────
  // Color (e), gemstone description (g), unique marks (i). All free
  // text + nullable. Form gates which categories show which fields.
  color: optionalTrimmedString,
  // What the ticket prints and the police report reads. For a ticket
  // written in Pawn, createLoanAction composes it from `stones` +
  // `gemstone_notes` (lib/pawn/stones gemstoneText); a value sent here is
  // only the fallback for a browser tab still open on the older form.
  gemstone_description: optionalTrimmedString,
  unique_marks: optionalTrimmedString,
  // ── Jewelry details (patches/0106) ────────────────────────────────
  // Gender + style are the shop's own (xPawn had them); brand / model /
  // serial are FS 539.001(8)(b)2.a-c for a watch or a signed piece.
  jewelry_gender: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z.enum(JEWELRY_GENDERS).nullable().optional(),
    )
    .transform((v) => v ?? null),
  jewelry_style: optionalTrimmedString,
  jewelry_brand: optionalTrimmedString,
  jewelry_model: optionalTrimmedString,
  jewelry_serial: optionalTrimmedString,
  // FS 539.001(8)(b)2.g in boxes. Arrives as the popup's JSON string;
  // normalizeStones never throws and drops anything that is not a stone.
  stones: z.preprocess(
    normalizeStones,
    z
      .array(
        z.object({
          qty: z.number().int().positive().max(9999).nullable(),
          type: z.string().max(60),
          carat: z.number().positive().max(99999).nullable(),
          color: z.string().max(40),
          cut: z.string().max(40),
          clarity: z.string().max(40),
        }),
      )
      .max(MAX_STONES),
  ),
  gemstone_notes: optionalTrimmedString,
  est_value: requiredDecimalNonNeg.default(0),
  // Either a Storage path (after upload) or null. The /pawn/new flow first
  // uploads the file, then includes the resulting path in this schema.
  photo_path: optionalTrimmedString,
  position: z.coerce.number().int().min(0).default(0),
  // ── Firearm attributes (patches/0041) ─────────────────────────────
  // All NULL except on rows where pawn_category_slug = 'firearms'.
  firearm_make: optionalTrimmedString,
  firearm_model: optionalTrimmedString,
  firearm_caliber: optionalTrimmedString,
  firearm_importer: optionalTrimmedString,
  firearm_serial_number: optionalTrimmedString,
  firearm_type: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z.enum(['handgun', 'rifle', 'shotgun', 'other']).nullable().optional(),
    )
    .transform((v) => v ?? null),
  firearm_barrel_length_inches: optionalDecimal,
  firearm_action_type: optionalTrimmedString,
  firearm_capacity: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z.coerce.number().int().min(0).max(1000).nullable().optional(),
    )
    .transform((v) => (v === null || v === undefined ? null : v)),
  // FS 539.001(8)(b)(2)(h) — finish + number of barrels.
  firearm_finish: optionalTrimmedString,
  firearm_number_of_barrels: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z.coerce.number().int().min(0).max(20).nullable().optional(),
    )
    .transform((v) => (v === null || v === undefined ? null : v)),
  // ── Electronic attributes (patches/0041) ──────────────────────────
  electronic_brand: optionalTrimmedString,
  electronic_model: optionalTrimmedString,
  electronic_serial: optionalTrimmedString,
  // ── Tool attributes (patches/0041) ────────────────────────────────
  tool_brand: optionalTrimmedString,
  tool_model: optionalTrimmedString,
  // ── The rest of FS 539.001(8)(b)2.a-d (patches/0107) ──────────────
  tool_serial: optionalTrimmedString,
  // An item in a category with no fields of its own (General, …).
  general_brand: optionalTrimmedString,
  general_model: optionalTrimmedString,
  general_serial: optionalTrimmedString,
  // Size of anything that is not jewelry ("55 in", "20V").
  item_size: optionalTrimmedString,
}).superRefine((item, ctx) => {
  // Karats for gold (1-24), parts per thousand for silver, platinum and
  // palladium (925, 950…), none for steel and the like — what the popup
  // offers, checked again here.
  if (!isValidPurity(item.metal_type, item.karat)) {
    ctx.addIssue({ code: 'custom', path: ['karat'], message: 'karat_for_metal' })
  }
})

export type CollateralItemInput = z.infer<typeof collateralItemSchema>

export const collateralItemsArraySchema = z
  .array(collateralItemSchema)
  .min(1, 'at_least_one_item')
  .max(50)

// ── Create loan ─────────────────────────────────────────────────────────────

export const loanCreateSchema = z.object({
  customer_id: z.string().uuid(),
  principal: requiredDecimalPositive,
  interest_rate_monthly: z
    .preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      // Physical bound only — the statutory cap depends on the tenant's
      // jurisdiction and is enforced in createLoanAction + the loans
      // trigger (patches/0048).
      z.coerce.number().min(0).max(1).finite(),
    ),
  // Optional snapshot of the selected rate's min_monthly_charge floor.
  // Empty/null = no per-rate floor (custom rate selection or rate has
  // no minimum configured).
  min_monthly_charge: optionalDecimal,
  term_days: z.coerce.number().int().min(1).max(180),
  issue_date: z
    .preprocess(
      (v) =>
        typeof v === 'string' && v.trim() === ''
          ? new Date().toISOString().slice(0, 10)
          : v,
      z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date'),
    ),
  // Server computes due_date from issue_date + term_days when absent. We
  // accept it for explicit override (e.g., custom term).
  due_date: optionalDate,
  // Storage path for signature image (uploaded prior to this action).
  signature_path: optionalTrimmedString,
  notes: optionalTrimmedString,
  collateral: collateralItemsArraySchema,
})

export type LoanCreateInput = z.infer<typeof loanCreateSchema>

// ── Payment ─────────────────────────────────────────────────────────────────

// The interest / principal split is NOT an input. The server computes it
// (interest first — lib/pawn/math.planLoanPayment) from the payoff it
// reads itself; a `principal_paid` / `interest_paid` sent by the browser is
// dropped here. Letting the client choose the split let a payment retire all
// principal with interest unpaid, which flipped the loan to redeemed with
// the interest forgiven. Fees are the only part the clerk enters.
// The fee field is OFF (CLAUDE.md rule 25): `fees_paid` is still parsed so
// the form posts as before, but the server prices every payment with a fee
// of 0 (planPayment in app/(staff)/pawn/[id]/actions.ts) whatever is sent.
//
// `periods` is how many periods the payment moves the due date (0 = it
// stays). `new_due_date` is the other way to ask: the day the clerk wants the
// ticket due. Either one is only a REQUEST: the server counts the move from
// the loan's current due date, works out the interest it takes, and refuses
// it unless the payment covers that (lib/pawn/math.planLoanPayment).
export const loanPaymentSchema = z
  .object({
    loan_id: z.string().uuid(),
    amount: requiredDecimalPositive,
    payment_method: paymentMethodSchema.default('cash'),
    fees_paid: requiredDecimalNonNeg.default(0),
    periods: z.coerce.number().int().min(0).max(MAX_EXTENSION_PERIODS).default(0),
    new_due_date: z.preprocess(
      (v) => (v == null || v === '' ? undefined : v),
      z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    ),
    notes: optionalTrimmedString,
    /** Owner / manager override: principal before interest (permission 'pawn.principal_first'). */
    principal_first: z.preprocess((v) => v === true || v === '1' || v === 'true' || v === 'on', z.boolean()).default(false),
  })
  .superRefine((v, ctx) => {
    if (v.fees_paid > v.amount + 0.0001) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fees_paid'],
        message: 'fees_exceed_amount',
      })
    }
  })

export type LoanPaymentInput = z.infer<typeof loanPaymentSchema>

/** Most tickets one "Pay together" takes. */
export const MAX_PAY_TOGETHER = 20

// Several tickets of one customer paid in one visit (recordPaymentsAction).
// Each ticket says what a single payment says; the method and the note are
// the visit's. The split and new due dates are decided by the server.
export const loanPaymentsSchema = z.object({
  payments: z
    .array(
      z
        .object({
          loan_id: z.string().uuid(),
          amount: requiredDecimalPositive,
          fees_paid: requiredDecimalNonNeg.default(0),
          periods: z.coerce.number().int().min(0).max(MAX_EXTENSION_PERIODS).default(0),
          new_due_date: z.preprocess(
            (v) => (v == null || v === '' ? undefined : v),
            z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .optional(),
          ),
        })
        .superRefine((v, ctx) => {
          if (v.fees_paid > v.amount + 0.0001) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['fees_paid'],
              message: 'fees_exceed_amount',
            })
          }
        }),
    )
    .min(2)
    .max(MAX_PAY_TOGETHER),
  payment_method: paymentMethodSchema.default('cash'),
  notes: optionalTrimmedString,
})

// ── Free time (a manager's gift) ────────────────────────────────────────────

// How long, and in which unit. The new due date and the interest forgiven
// are NOT inputs: the server works them out (lib/pawn/math.planFreeTime).
export const loanFreeTimeSchema = z.object({
  loan_id: z.string().uuid(),
  quantity: z.coerce.number().int().min(1).max(MAX_FREE_DAYS),
  unit: z.enum(['days', 'periods']),
  notes: optionalTrimmedString,
})

export type LoanFreeTimeInput = z.infer<typeof loanFreeTimeSchema>

/** The same free time on several tickets of one customer (giveFreeTimeTogetherAction). */
export const loanFreeTimeTogetherSchema = z.object({
  loan_ids: z.array(z.string().uuid()).min(1).max(MAX_PAY_TOGETHER),
  quantity: z.coerce.number().int().min(1).max(MAX_FREE_DAYS),
  unit: z.enum(['days', 'periods']),
  notes: optionalTrimmedString,
})

// ── Forfeiture ──────────────────────────────────────────────────────────────

export const loanForfeitSchema = z.object({
  loan_id: z.string().uuid(),
  notes: optionalTrimmedString,
})

export type LoanForfeitInput = z.infer<typeof loanForfeitSchema>

// ── Void ────────────────────────────────────────────────────────────────────

export const loanVoidSchema = z.object({
  loan_id: z.string().uuid(),
  reason: z.string().trim().min(10, 'too_short').max(2000),
})

export type LoanVoidInput = z.infer<typeof loanVoidSchema>

// ── Void ONE payment ────────────────────────────────────────────────────────

// Which payment, and why. What comes back with it (the due date, an open
// ticket) is worked out by the server (lib/pawn/payment-void).
export const loanPaymentVoidSchema = z.object({
  loan_id: z.string().uuid(),
  event_id: z.string().uuid(),
  reason: z.string().trim().min(10, 'too_short').max(2000),
})

export type LoanPaymentVoidInput = z.infer<typeof loanPaymentVoidSchema>

// ── File constraints (signature) ────────────────────────────────────────────
// Collateral photos upload from the browser: lib/uploads/intake-photos.

export const ALLOWED_SIGNATURE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'application/pdf',
] as const

export const MAX_SIGNATURE_BYTES = 5 * 1024 * 1024 // 5 MB
