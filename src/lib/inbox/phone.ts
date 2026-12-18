/**
 * Phone numbers as the text inbox and text campaigns key them (rule 77).
 * Pure, no Node imports — the browser may import it (text-inbox.ts uses
 * node:crypto, so screens import these from here). `text_phone_key()` in
 * SQL is the same rule — change both.
 */

/**
 * The key of a conversation: the number's last 10 digits (US numbers with or
 * without +1 are the same conversation). null = not a phone number (a short
 * code or an alphanumeric sender has no conversation to answer).
 */
export function phoneKey(raw: string | null | undefined): string | null {
  const digits = (raw ?? '').replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 15) return null
  return digits.slice(-10)
}

/** A number as E.164 for sending: what Twilio gave us when it is one, else +1 and the key. */
export function sendableNumber(fromNumber: string | null, key: string): string | null {
  const raw = (fromNumber ?? '').trim()
  if (/^\+[1-9]\d{9,14}$/.test(raw) && phoneKey(raw) === key) return raw
  return /^\d{10}$/.test(key) ? `+1${key}` : null
}
