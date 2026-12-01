/**
 * FFL gun log (patches/0153) — pure rules shared by the counter and the FFL
 * pages. The book itself is written only by the database (triggers +
 * ffl_* functions); this file decides what the app hands it.
 */

/** A pawn / purchase item is a firearm when it is filed under the Firearms tile. */
export const FIREARMS_CATEGORY_SLUG = 'firearms'

export const FIREARM_TYPES = ['handgun', 'rifle', 'shotgun', 'frame_receiver', 'other'] as const
export type FirearmType = (typeof FIREARM_TYPES)[number]

export function isFirearmType(v: unknown): v is FirearmType {
  return typeof v === 'string' && (FIREARM_TYPES as readonly string[]).includes(v)
}

const clean = (v: string | null | undefined) => {
  const t = (v ?? '').trim()
  return t ? t : null
}

/**
 * The firearm columns an inventory row gets from a pawn collateral item
 * (forfeit, Florida purchase). brand / model / serial_number already come
 * from inventoryDetailsFromCollateral. For anything not a firearm: just
 * is_firearm = false.
 */
export function firearmInventoryFields(item: {
  pawn_category_slug: string | null
  firearm_type: string | null
  firearm_caliber: string | null
  firearm_importer: string | null
}): {
  is_firearm: boolean
  firearm_type: FirearmType | null
  firearm_caliber: string | null
  firearm_importer: string | null
} {
  if (item.pawn_category_slug !== FIREARMS_CATEGORY_SLUG) {
    return { is_firearm: false, firearm_type: null, firearm_caliber: null, firearm_importer: null }
  }
  return {
    is_firearm: true,
    firearm_type: isFirearmType(item.firearm_type) ? item.firearm_type : 'other',
    firearm_caliber: clean(item.firearm_caliber),
    firearm_importer: clean(item.firearm_importer),
  }
}

/** Database refusals the FFL screens and the counter translate (t.ffl.errors keys). */
export const FFL_ERRORS = [
  'ffl_4473_required',
  'ffl_customer_required',
  'ffl_seller_required',
  'ffl_firearm_status',
  'firearm_not_online',
  'ffl_loan_not_redeemed',
  'ffl_nothing_to_release',
  'ffl_item_not_for_sale',
  'ffl_items_required',
  'ffl_item_incomplete',
  'ffl_reason_required',
  'ffl_bad_field',
  'ffl_line_not_found',
  'loan_not_open',
] as const
export type FflError = (typeof FFL_ERRORS)[number] | 'invalid' | 'generic'

export function fflError(message: string | null | undefined): FflError {
  const m = message ?? ''
  return FFL_ERRORS.find((t) => m.includes(t)) ?? 'generic'
}

/** Fields a manager may correct on a book line (ffl_book_correct). */
export const FFL_CORRECTABLE = [
  'manufacturer',
  'importer',
  'model',
  'serial_number',
  'firearm_type',
  'caliber',
  'acq_name',
  'acq_address',
  'acq_ffl_number',
  'disp_name',
  'disp_address',
  'disp_ffl_number',
  'form_4473_number',
  'nics_transaction_number',
] as const
export type FflCorrectable = (typeof FFL_CORRECTABLE)[number]

/** Who can see / use the FFL pages, and who can correct the book. */
export const FFL_ROLES = ['owner', 'chain_admin', 'manager', 'pawn_clerk'] as const
export const FFL_CORRECT_ROLES = ['owner', 'chain_admin', 'manager'] as const
