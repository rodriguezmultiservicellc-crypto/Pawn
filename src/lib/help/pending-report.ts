/**
 * The picture the header's "Report a problem" button took, carried to the
 * Report a problem form (Eddy, 2026-12-10). Browser memory only: the button
 * sets it, then moves to /help?tab=report with the router (same page
 * session), and the form takes it once. A reload simply loses it.
 */

export type PendingReport = {
  /** The screen picture, or null when the person skipped it. */
  file: File | null
  /** Where the person was when they pressed the button. */
  pageUrl: string
  /** Text to start the form with: what the person asked the assistant and
   *  what it answered (the chat's "Report a problem"). */
  description?: string
}

let pending: PendingReport | null = null

export function setPendingReport(p: PendingReport): void {
  pending = p
}

/** What the button left, without taking it (safe to call twice). */
export function peekPendingReport(): PendingReport | null {
  return pending
}

export function clearPendingReport(): void {
  pending = null
}
