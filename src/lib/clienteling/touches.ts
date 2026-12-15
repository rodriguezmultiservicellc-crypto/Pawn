/**
 * Sales CRM: a contact a person made with a customer (patches/0245; CLAUDE.md
 * rule 68). Pure — the browser may import it.
 *
 * The kinds, and each kind's outcomes, are also CHECKs on customer_touches in
 * patches/0245 (the outcomes: patches/0246) — change both.
 */

export const TOUCH_KINDS = ['call', 'visit', 'text', 'email'] as const
export type TouchKind = (typeof TOUCH_KINDS)[number]

/** What a person logs by hand. A text / email touch is written only by sending one. */
export const LOGGED_KINDS = ['call', 'visit'] as const
export type LoggedKind = (typeof LOGGED_KINDS)[number]

export const TOUCH_OUTCOMES = {
  call: ['reached', 'voicemail', 'no_answer', 'wrong_number'],
  visit: ['came_in', 'no_show'],
  // 'failed' = the text / email service REFUSED it. 'unknown' = the request
  // went and no answer was read (patches/0246): it may be with the customer —
  // never told as "not sent".
  text: ['sent', 'failed', 'unknown'],
  email: ['sent', 'failed', 'unknown'],
} as const satisfies Record<TouchKind, ReadonlyArray<string>>
export type TouchOutcome = (typeof TOUCH_OUTCOMES)[TouchKind][number]

export const TOUCH_BODY_MAX = 2000

export type TouchError = 'bad_touch_kind' | 'bad_outcome' | 'touch_too_long'
export type CleanTouch = { kind: LoggedKind; outcome: TouchOutcome; body: string | null }

/** A call or a visit a person is logging: its kind, one of that kind's outcomes, optional notes. */
export function cleanTouch(input: {
  kind: string
  outcome: string
  body: string
}): { ok: true; value: CleanTouch } | { ok: false; error: TouchError } {
  const kind = LOGGED_KINDS.find((k) => k === input.kind)
  if (!kind) return { ok: false, error: 'bad_touch_kind' }
  const outcome = (TOUCH_OUTCOMES[kind] as ReadonlyArray<TouchOutcome>).find((o) => o === input.outcome)
  if (!outcome) return { ok: false, error: 'bad_outcome' }
  const body = String(input.body ?? '').trim()
  if (body.length > TOUCH_BODY_MAX) return { ok: false, error: 'touch_too_long' }
  return { ok: true, value: { kind, outcome, body: body === '' ? null : body } }
}

/**
 * A logged call or visit may be removed by the person who logged it, or by
 * someone with 'clienteling.manage'. A sent message is never removed: it is
 * the record of who wrote to the customer.
 */
export function mayRemoveTouch(a: { kind: string; byUser: string | null; userId: string; canManage: boolean }): boolean {
  if (a.kind !== 'call' && a.kind !== 'visit') return false
  return a.canManage || a.byUser === a.userId
}

/**
 * What a follow-up closed by logging a contact keeps as "what happened": the
 * notes, cut to its 300 characters. Counted and cut by CHARACTER (code
 * point), as the database counts them — never through the middle of an emoji.
 */
export function followupOutcomeFrom(body: string | null): string | null {
  if (!body) return null
  const chars = Array.from(body)
  return chars.length <= 300 ? body : `${chars.slice(0, 299).join('')}…`
}
