/**
 * What the xPawn pawn-ticket import returns to the wizard — the shapes built
 * by xpawn_import_plan / xpawn_import_finish (patches/0161). Client-safe.
 */

export type XpawnStatus = 'active' | 'extended' | 'partial_paid' | 'redeemed' | 'forfeited' | 'voided'

export type XpawnFlag = 'sol_pawn_activity' | 'events_gone' | 'principal_changed' | 'police_hold' | 'forfeit_too_early'

export type XpawnAction = 'new' | 'missing_customer' | 'sync' | 'same' | 'kept' | 'flag'

export type XpawnPlan = {
  staged: number
  by_action: Partial<Record<XpawnAction, number>>
  new: {
    loans: number
    items: number
    events: number
    principal: number
    open_loans: number
    open_principal: number
    by_status: Partial<Record<XpawnStatus, number>>
    first_issue: string | null
    last_issue: string | null
    renumbered: number
  }
  sync: {
    loans: number
    events: number
    money: number
    to_status: Partial<Record<XpawnStatus, number>>
  }
  sync_rows: Array<{ ticket: string; from: XpawnStatus; to: XpawnStatus; due_date: string }>
  flags: Array<{ ticket: string; xpawn: XpawnStatus; sol_pawn: XpawnStatus; flags: XpawnFlag[] }>
  flag_count: number
  missing: {
    tickets: number
    open_tickets: number
    customers: number
    list: Array<{ customer_key: number; tickets: number; open: number; last_issue: string }>
  }
  gone_from_files: number
  counter_now: number | null
  counter_after: number
  /** [first old ticket key, last old ticket key] — one transaction each. */
  batches: Array<[number, number]>
  skipped: Partial<Record<'buy' | 'test_customer' | 'no_amount' | 'bad_date', number>>
  skipped_open: Array<{ ticket: string; reason: string }>
  rate_approximated: number
  source: { tickets?: number; payments?: number; items?: number; orphan_payments?: number; orphan_items?: number; files?: string[] }
}

export type XpawnTotals = {
  loans: number
  principal: number
  open_loans: number
  items: number
  events: number
  principal_paid: number
  interest_paid: number
  fees_paid: number
}

export type XpawnResult = {
  ok: boolean
  expected: XpawnTotals
  actual: XpawnTotals
  status_differs: number
  counter: number | null
}

/** Whole tickets per upload chunk (a few hundred KB gzipped). */
export const XPAWN_CHUNK_TICKETS = 750

/** Error codes the route returns; the page translates each. */
export type XpawnImportError =
  | 'not_signed_in'
  | 'no_tenant'
  | 'not_authorized'
  | 'bad_body'
  | 'bad_chunk'
  | 'missing_columns'
  | 'run_not_found'
  | 'run_closed'
  | 'missing_customers'
  | 'batches_missing'
  | 'batch_failed'
  | 'failed'

/** A database error message → the wizard's error code. */
export function xpawnErrorCode(message: string): XpawnImportError {
  if (message.includes('xpawn_run_not_found')) return 'run_not_found'
  if (message.includes('xpawn_run_not_staging') || message.includes('xpawn_run_not_planned')) return 'run_closed'
  if (message.includes('xpawn_batches_missing')) return 'batches_missing'
  return 'batch_failed'
}
