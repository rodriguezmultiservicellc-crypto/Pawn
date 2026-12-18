// src/lib/deletes/rules.ts
//
// Deleting stock and customers (patches/0159; Eddy, 2026-12-01). A delete
// is always a SOFT delete (rule 2): `deleted_at` + who + why, and it can be
// undone from the list's Deleted filter. Pure: no I/O.
//
// The reason lists are ALSO CHECK constraints in 0159 — change both.
// The database refuses the same blocks (trigger inventory_delete_guard);
// these checks exist to answer in the clerk's language first. The one
// block the database does not hold is the buy hold (the buy rollbacks
// delete their own held items), so the screen is its only gate.

// Who may delete, restore and see the Deleted lists is a permission
// (patches/0191): 'inventory.delete' for stock, 'customers.delete' for
// customers.

export const INVENTORY_DELETE_REASONS = [
  'entered_in_error',
  'damaged',
  'lost_stolen',
  'scrapped_outside',
  'other',
] as const
export type InventoryDeleteReason = (typeof INVENTORY_DELETE_REASONS)[number]

export const CUSTOMER_DELETE_REASONS = [
  'duplicate',
  'entered_in_error',
  'customer_request',
  'other',
] as const
export type CustomerDeleteReason = (typeof CUSTOMER_DELETE_REASONS)[number]

/** "Other" needs a note; every reason may carry one. */
export const DELETE_NOTE_MAX = 500

export type DeleteReasonInput<R extends string> =
  | { ok: true; reason: R | null; note: string | null }
  | { ok: false; error: 'reason_required' | 'note_required' }

export function parseDeleteReason<R extends string>(
  allowed: readonly R[],
  reasonRaw: unknown,
  noteRaw: unknown,
  /** The shop / person may skip the reason (patches/0208): none = NULL. */
  reasonOptional = false,
): DeleteReasonInput<R> {
  const reason = typeof reasonRaw === 'string' ? reasonRaw.trim() : ''
  const noteText = typeof noteRaw === 'string' ? noteRaw.trim().slice(0, DELETE_NOTE_MAX) : ''
  if (!reason && reasonOptional) return { ok: true, reason: null, note: noteText || null }
  if (!(allowed as readonly string[]).includes(reason)) return { ok: false, error: 'reason_required' }
  const note = typeof noteRaw === 'string' ? noteRaw.trim().slice(0, DELETE_NOTE_MAX) : ''
  if (reason === 'other' && !note) return { ok: false, error: 'note_required' }
  return { ok: true, reason: reason as R, note: note || null }
}

export type InventoryDeleteBlock =
  | 'sold'
  | 'used_in_repair'
  | 'transferred'
  | 'reserved'
  | 'on_layaway'
  | 'consigned'
  | 'buy_hold'
  | 'memo'

export type InventoryDeleteFacts = {
  status: string
  reserved_order_id: string | null
  consignor_id: string | null
  source: string
  hold_until: string | null
  /** On memo from a vendor (patches/0325): the vendor's, returned instead. Optional = not on memo. */
  memo_id?: string | null
  /** An ACTIVE layaway holds this piece. */
  onLayaway: boolean
}

/**
 * Why this piece may not be deleted, or null. A bought piece still inside
 * its hold (`hold_until` on or after the shop's today) may be wanted by the
 * police (Fla. Stat. § 539.001(9)(c)) — it waits for the hold to end.
 */
export function inventoryDeleteBlock(
  item: InventoryDeleteFacts,
  today: string,
): InventoryDeleteBlock | null {
  if (item.status === 'sold') return 'sold'
  if (item.status === 'used_in_repair') return 'used_in_repair'
  if (item.status === 'transferred') return 'transferred'
  if (item.reserved_order_id) return 'reserved'
  if (item.onLayaway) return 'on_layaway'
  if (item.consignor_id) return 'consigned'
  if (item.memo_id) return 'memo'
  if (item.source === 'bought' && item.hold_until && item.hold_until >= today) return 'buy_hold'
  return null
}

/** The database's refusals (0159 + the gun log) → the same block names. */
export function inventoryDeleteDbError(message: string): InventoryDeleteBlock | 'firearm' | null {
  if (message.includes('inventory_delete_reserved')) return 'reserved'
  if (message.includes('inventory_delete_consigned')) return 'consigned'
  if (message.includes('memo_piece_delete')) return 'memo'
  if (message.includes('inventory_delete_on_layaway')) return 'on_layaway'
  if (message.includes('inventory_delete_status')) return 'sold'
  if (message.includes('ffl_firearm_status')) return 'firearm'
  return null
}

export type RestoreBlock = 'firearm' | 'merged' | 'duplicate' | 'receipt_voided'

/** A firearm comes back only through the gun log (rule 43). */
export function inventoryRestoreBlock(item: { is_firearm: boolean }): RestoreBlock | null {
  return item.is_firearm ? 'firearm' : null
}

/** A customer merged into another stays merged — restoring would duplicate them. */
export function customerRestoreBlock(c: { merged_into_id: string | null }): RestoreBlock | null {
  return c.merged_into_id ? 'merged' : null
}
