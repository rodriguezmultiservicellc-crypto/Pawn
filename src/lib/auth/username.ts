/**
 * Usernames and counter PINs (patches/0195; Eddy, 2026-12-04). Pure.
 *
 * - A username is a GLOBAL sign-in name: lowercase, 3-30 of a-z 0-9 . _ -,
 *   starting with a letter or a digit. The same rule is a CHECK on
 *   profiles.username — change both.
 * - A person with no email gets an account whose email is
 *   <uuid>@staff.solpawn.invalid: never mailed (the .invalid TLD cannot
 *   exist), so only the shop's owner can set its password.
 * - A PIN is 4-8 digits; the same rule is in staff_pin_set / staff_pin_match.
 */

export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/
export const PIN_RE = /^[0-9]{4,8}$/
export const STAFF_ONLY_EMAIL_DOMAIN = 'staff.solpawn.invalid'

/** What the person typed, the way it is stored. */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase()
}

export function isValidUsername(u: string): boolean {
  return USERNAME_RE.test(u)
}

export function isValidPin(p: string): boolean {
  return PIN_RE.test(p)
}

/** The sign-in box holds an email when it has an @, else a username. */
export function looksLikeEmail(s: string): boolean {
  return s.includes('@')
}

/** A new no-email account's (never mailed) email. */
export function newStaffOnlyEmail(): string {
  return `${crypto.randomUUID()}@${STAFF_ONLY_EMAIL_DOMAIN}`
}

/** Is this account username-only (no real email)? */
export function isStaffOnlyEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith(`@${STAFF_ONLY_EMAIL_DOMAIN}`)
}
