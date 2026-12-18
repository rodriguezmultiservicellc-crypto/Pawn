/**
 * Memo stock from vendors (patches/0325; Eddy, 2026-12-19). Pure rules the
 * screens and actions share; the database decides everything that moves
 * money (inventory_memos, the memo bill, the piece's status trigger).
 */

import { addDaysIso } from '@/lib/pawn/math'

/** How a memo ends — the CHECK of inventory_memos.end_kind. Change both. */
export const MEMO_END_KINDS = ['sold', 'returned', 'bought', 'cancelled'] as const
export type MemoEndKind = (typeof MEMO_END_KINDS)[number]

/** What staff may end a memo with (a sale ends one by itself). */
export const MEMO_STAFF_END_KINDS = ['returned', 'bought', 'cancelled'] as const
export type MemoStaffEndKind = (typeof MEMO_STAFF_END_KINDS)[number]

/** How many days before its return-by date a piece shows as "due soon". */
export const MEMO_DUE_SOON_DAYS = 7

export type MemoDueState = 'none' | 'ok' | 'soon' | 'overdue'

/** A return-by date against the shop's today (both YYYY-MM-DD). */
export function memoDueState(returnBy: string | null, today: string): MemoDueState {
  if (!returnBy) return 'none'
  if (returnBy < today) return 'overdue'
  if (returnBy <= addDaysIso(today, MEMO_DUE_SOON_DAYS)) return 'soon'
  return 'ok'
}

/** The refusals the memo functions raise, as one code the screens translate. */
export const MEMO_ERRORS = [
  'memo_vendor_not_found',
  'memo_items_invalid',
  'memo_notes_too_long',
  'memo_not_found',
  'memo_ended',
  'memo_cost_invalid',
  'memo_end_kind_invalid',
  'memo_return_not_in_stock',
  'memo_piece_delete',
  'memo_piece_status',
  'memo_piece_cost',
  'memo_piece_consigned',
  'receipt_void_memo_bill',
  // Undo (patches/0332).
  'memo_undo_not_found',
  'memo_undo_done',
  'memo_undo_later',
  'memo_undo_piece',
  'memo_undo_bill_paid',
] as const
export type MemoError = (typeof MEMO_ERRORS)[number] | 'failed'

/** 'memo_return_not_in_stock:held' → 'memo_return_not_in_stock'; anything unknown → 'failed'. */
export function memoErrorCode(message: string | null | undefined): MemoError {
  const head = (message ?? '').split(':')[0].trim()
  return (MEMO_ERRORS as ReadonlyArray<string>).includes(head) ? (head as MemoError) : 'failed'
}

/** What an Undo takes back (patches/0332): an ended memo (returned / bought /
 *  cancelled → memo_end_undo) or one change of an open memo (memo_edit_undo). */
export type MemoUndo = { kind: 'end'; memoId: string } | { kind: 'edit'; editId: string }

/** The end kinds staff can undo (a sale is undone by undoing the sale). */
export function undoableEnd(m: { endKind: string | null; undoneAt: string | null }): boolean {
  return m.undoneAt == null && (m.endKind === 'returned' || m.endKind === 'bought' || m.endKind === 'cancelled')
}

/** Why memo_start skipped a piece (its answer's `why`). */
export const MEMO_SKIP_REASONS = ['not_found', 'already_memo', 'consigned', 'reserved', 'firearm', 'no_cost'] as const
export type MemoSkipReason = (typeof MEMO_SKIP_REASONS)[number] | 'status'

/** 'status_sold' → 'status' (the screen names the status itself). */
export function memoSkipReason(why: string): MemoSkipReason {
  if (why.startsWith('status_')) return 'status'
  return (MEMO_SKIP_REASONS as ReadonlyArray<string>).includes(why) ? (why as MemoSkipReason) : 'not_found'
}

/** Memo stock's search box (Eddy, 2026-12-19): every typed word must appear in
 *  the piece's SKU, description, vendor or memo notes (case and accents ignored). */
export function memoMatches(
  m: { sku: string | null; description: string | null; vendor: string; notes: string | null },
  query: string,
): boolean {
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const hay = fold([m.sku, m.description, m.vendor, m.notes].filter(Boolean).join(' '))
  return words.every((w) => hay.includes(w))
}
