/**
 * Sol's contact details for Sol's own marketing websites (Tocoloro's three
 * sites; channel T-15, Eddy 2026-12-17): the JSON of
 * GET /api/tocoloro/v1/contact, and the key that opens it. Pure —
 * contact-api.test.ts. The key's storage and the route are
 * contact-api-server.ts and the route file.
 *
 * Read-only, and only what Admin > Contact holds (company, phone, email,
 * address, website, WhatsApp, social pages). Sol keeps no opening hours, so
 * `hours` is always null and the website keeps its own.
 */

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { PlatformContact } from './contact'

export type ContactAddress = { line1: string | null; city: string | null; state: string | null; postal: string | null }

/**
 * "3308 W. Columbus Dr., Tampa, FL, 33607" (or "…, Tampa, FL 33607") into
 * parts. What cannot be told apart stays in line1 and the rest is null — the
 * website also gets the whole text.
 */
export function parseAddress(text: string): ContactAddress {
  const whole = text.trim()
  if (whole === '') return { line1: null, city: null, state: null, postal: null }
  const m = /^(.*?),\s*([^,]+?),\s*([A-Za-z]{2})[,\s]+(\d{5}(?:-\d{4})?)$/.exec(whole)
  if (!m) return { line1: whole, city: null, state: null, postal: null }
  return { line1: m[1].trim(), city: m[2].trim(), state: m[3].toUpperCase(), postal: m[4] }
}

const orNull = (v: string): string | null => (v.trim() === '' ? null : v.trim())

/** The answer of GET /api/tocoloro/v1/contact. Every field may be null. */
export function contactApiBody(contact: PlatformContact, updatedAt: string | null) {
  return {
    company: orNull(contact.company),
    phone: orNull(contact.phone),
    email: orNull(contact.email),
    address: parseAddress(contact.address),
    address_text: orNull(contact.address),
    /** Sol keeps no opening hours: the website shows its own. */
    hours: null,
    whatsapp: orNull(contact.whatsapp),
    website: orNull(contact.website),
    social: {
      instagram: orNull(contact.instagram),
      facebook: orNull(contact.facebook),
      tiktok: orNull(contact.tiktok),
      youtube: orNull(contact.youtube),
    },
    updated_at: updatedAt,
  }
}

// ── The key ─────────────────────────────────────────────────────────────

export const CONTACT_KEY_PREFIX = 'solc_'

/** A new key (shown once) and what Sol stores of it. */
export function newContactKey(): { key: string; hash: string; hint: string } {
  const key = CONTACT_KEY_PREFIX + randomBytes(32).toString('base64url')
  return { key, hash: hashContactKey(key), hint: key.slice(-4) }
}

export function hashContactKey(key: string): string {
  return createHash('sha256').update(key).digest('hex')
}

/** The key of an `Authorization: Bearer …` header, or null. */
export function bearerKey(header: string | null): string | null {
  const m = /^Bearer\s+(solc_[A-Za-z0-9_-]{43})$/.exec((header ?? '').trim())
  return m ? m[1] : null
}

/** Does this key match the stored hash? (constant time) */
export function contactKeyMatches(key: string | null, storedHash: string | null): boolean {
  if (!key || !storedHash || !/^[0-9a-f]{64}$/.test(storedHash)) return false
  const a = Buffer.from(hashContactKey(key), 'hex')
  const b = Buffer.from(storedHash, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}
