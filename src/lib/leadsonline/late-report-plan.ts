/**
 * Reporting late the pawn tickets the old program (xPawn) never uploaded to
 * LeadsOnline (Eddy, 2026-12-03). Pure — the server side is late-report.ts.
 *
 * Only an IMPORTED ticket (loans.legacy_ref) that has no police intake row
 * yet can be reported this way; a ticket written in Sol Jewelry Suite already got its
 * row when it was written (rule 15). A voided ticket is not reported: no loan
 * was made.
 */

/** At most this many tickets per check / report (one LeadsOnline call each). */
export const LATE_REPORT_MAX = 25

/** "15665, 15666 15700" → ['15665', '15666', '15700'], digits only, no repeats. */
export function parseTicketNumbers(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split(/[\s,;]+/)) {
    const n = raw.trim().replace(/^PT-0*/i, '')
    if (/^\d{1,9}$/.test(n) && !out.includes(n)) out.push(n)
  }
  return out
}

/** The old program's clerk, from the note the import wrote
 *  ("… written by ER)."); '' when the note does not say. */
export function importedClerk(notes: string | null | undefined): string {
  const m = /written by ([A-Za-z0-9]{1,10})\)/.exec(notes ?? '')
  return m ? m[1].toUpperCase() : ''
}

export type LateReportState = 'ready' | 'not_found' | 'not_imported' | 'already_reported' | 'voided'

export function lateReportState(loan: {
  legacy_ref: string | null
  status: string
  hasIntakeRow: boolean
} | null): LateReportState {
  if (!loan) return 'not_found'
  if (loan.hasIntakeRow) return 'already_reported'
  if (!loan.legacy_ref) return 'not_imported'
  if (loan.status === 'voided') return 'voided'
  return 'ready'
}

/** A numeric column as the police snapshot keeps it (a number, or null). */
export function snapshotNumber(v: number | string | null | undefined): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}
