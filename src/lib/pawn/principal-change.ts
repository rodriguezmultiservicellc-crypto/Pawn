/**
 * Changing a pawn's principal the same day (patches/0278; Eddy, 2026-12-16).
 * Pure: the amount the clerk types, and what the database's answer means.
 * The rules themselves live in loan_principal_change() — never repeat them.
 */

/** The refusals loan_principal_change() answers (before the ':' detail). */
export const PRINCIPAL_CHANGE_REFUSALS = [
  'not_found',
  'imported',
  'closed',
  'too_late',
  'has_activity',
  'sent_to_police',
  'same_amount',
  'bad_amount',
  'below_min',
  'rate_cap',
  'bad_reason',
] as const
export type PrincipalChangeRefusal = (typeof PRINCIPAL_CHANGE_REFUSALS)[number]

/** "200", "200.5", "$1,200.50" → 200 / 200.5 / 1200.5; anything else → null. Whole cents only. */
export function parsePrincipal(input: string): number | null {
  const s = input.trim().replace(/^\$/, '').replace(/,/g, '')
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s)) return null
  const n = Number(s)
  return n > 0 ? n : null
}

/** The database's answer → ok, or the refusal and its detail (an amount or a rate). */
export function readPrincipalAnswer(answer: string): { ok: true } | { ok: false; code: PrincipalChangeRefusal; detail: string | null } {
  if (answer === 'ok') return { ok: true }
  const [head, ...rest] = answer.split(':')
  const code = (PRINCIPAL_CHANGE_REFUSALS as ReadonlyArray<string>).includes(head) ? (head as PrincipalChangeRefusal) : 'not_found'
  return { ok: false, code, detail: rest.length > 0 ? rest.join(':') : null }
}
