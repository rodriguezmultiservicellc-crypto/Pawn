/**
 * Repair send-outs to an outside workshop (patches/0331). Pure.
 *
 * The customer's ticket never leaves the store; a SEND-OUT records which of
 * its items went to which workshop, the weight out and back, the workshop's
 * quote and final price, and how it ended. The database writes everything
 * (repair_sendout_create / _update / _receive / _close); these are the rules
 * the screens share.
 */

/** How a send-out stands — also the CHECK on repair_sendouts.status (change both). */
export const SENDOUT_STATUSES = ['out', 'returned', 'rejected', 'damaged', 'lost', 'cancelled'] as const
export type SendoutStatus = (typeof SENDOUT_STATUSES)[number]

/** Came back (weighed back in): repair_sendout_receive. */
export const SENDOUT_BACK_OUTCOMES = ['returned', 'rejected', 'damaged'] as const
export type SendoutBackOutcome = (typeof SENDOUT_BACK_OUTCOMES)[number]

/** Closed without coming back: repair_sendout_close (a note is required). */
export const SENDOUT_CLOSE_KINDS = ['lost', 'cancelled'] as const
export type SendoutCloseKind = (typeof SENDOUT_CLOSE_KINDS)[number]

/** A store with its own bench, one that sends everything out, or both —
 *  settings.repair_workshop_mode, also a CHECK (change both). */
export const WORKSHOP_MODES = ['in_house', 'send_out', 'both'] as const
export type WorkshopMode = (typeof WORKSHOP_MODES)[number]

export function workshopModeOf(raw: unknown): WorkshopMode {
  return (WORKSHOP_MODES as ReadonlyArray<string>).includes(String(raw)) ? (raw as WorkshopMode) : 'in_house'
}

/** The bench's own menu links, hidden in send_out mode (display only, rule 52). */
export const BENCH_LINKS: ReadonlyArray<string> = ['/repair/my-jobs', '/repair/bench-stock']

/** The store does the work itself (technician screens shown). */
export function hasBench(mode: WorkshopMode): boolean {
  return mode !== 'send_out'
}

/** The refusals the send-out functions raise, as one code the screens translate. */
export const SENDOUT_ERRORS = [
  'repair_at_workshop',
  'repair_sendout_ticket_not_found',
  'repair_sendout_ticket_status',
  'repair_sendout_workshop_not_found',
  'repair_sendout_items_invalid',
  'repair_sendout_item_already_out',
  'repair_sendout_weight_required',
  'repair_sendout_weight_back_required',
  'repair_sendout_text_too_long',
  'repair_sendout_amount_invalid',
  'repair_sendout_back_in_past',
  'repair_sendout_previous_invalid',
  'repair_sendout_not_found',
  'repair_sendout_ended',
  'repair_sendout_outcome_invalid',
  'repair_sendout_note_required',
  'repair_sendout_cost_only_returned',
  'repair_sendout_photos_invalid',
  // A Sol workshop (patches/0334).
  'repair_partner_not_connected',
  'repair_partner_paused',
  'repair_partner_workshop_off',
  'repair_partner_not_shipped',
  'repair_partner_started',
] as const
export type SendoutError = (typeof SENDOUT_ERRORS)[number] | 'photos_not_found' | 'not_allowed' | 'failed'

/** 'repair_sendout_item_already_out:2' → 'repair_sendout_item_already_out'; unknown → 'failed'. */
export function sendoutErrorCode(message: string | null | undefined): SendoutError {
  const head = (message ?? '').split(':')[0].trim()
  return (SENDOUT_ERRORS as ReadonlyArray<string>).includes(head) ? (head as SendoutError) : 'failed'
}

/** The item number a refusal names ('…:2' → 2), when it names one. */
export function sendoutErrorItem(message: string | null | undefined): number | null {
  const tail = (message ?? '').split(':')[1]
  const n = Number(tail)
  return Number.isInteger(n) && n > 0 ? n : null
}

/** How long until it should be back. 'late' = past the expected date. */
export type SendoutDue = 'none' | 'ok' | 'soon' | 'late'
export const SENDOUT_DUE_SOON_DAYS = 2

export function sendoutDue(expectedBack: string | null, today: string, status: SendoutStatus = 'out'): SendoutDue {
  if (status !== 'out' || !expectedBack) return 'none'
  if (expectedBack < today) return 'late'
  const soon = new Date(`${today}T00:00:00Z`)
  soon.setUTCDate(soon.getUTCDate() + SENDOUT_DUE_SOON_DAYS)
  return expectedBack <= soon.toISOString().slice(0, 10) ? 'soon' : 'ok'
}

/** Dollars typed in a money box → a number with at most 2 decimals, or null
 *  for blank; undefined = not a valid amount. */
export function parseMoney(raw: unknown): number | null | undefined {
  const s = String(raw ?? '').trim().replace(/[$,\s]/g, '')
  if (s === '') return null
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return undefined
  return Number(s)
}

/** The weight to start the Send out box with: the tech's weigh-in, else intake's. */
export function startWeight(item: { received_weight_grams: number | null; weight_grams: number | null }): number | null {
  return item.received_weight_grams ?? item.weight_grams ?? null
}
