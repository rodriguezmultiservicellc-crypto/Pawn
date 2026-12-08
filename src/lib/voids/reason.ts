/**
 * Does a void / cancel / delete need a typed reason (patches/0208; Eddy,
 * 2026-12-08)? Pure — the browser imports it too.
 *
 *   settings.void_reason_required = FALSE  → optional for everyone.
 *   TRUE (default) → required, unless the person holds
 *   'settings.void_without_reason' (owner / chain_admin have every key).
 *
 * A void with nothing typed keeps VOID_NO_REASON, so every record (and the
 * database's own checks) still says something.
 */

export const VOID_NO_REASON = 'No reason given'

export function voidReasonOptional(shopRequires: boolean, canSkip: boolean): boolean {
  return !shopRequires || canSkip
}

/**
 * Can the dialog's button be pressed. A reason that IS typed keeps the
 * screen's minimum either way (the server's schemas check the same); an
 * optional one may also be left empty.
 */
export function voidReasonReady(text: string, optional: boolean, min: number): boolean {
  const n = text.trim().length
  return n >= min || (optional && n === 0)
}

/** What the server keeps: the typed reason, or VOID_NO_REASON when allowed. */
export function voidReasonOrDefault(raw: unknown, optional: boolean): string | null {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (text) return text
  return optional ? VOID_NO_REASON : null
}
