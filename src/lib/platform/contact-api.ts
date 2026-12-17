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
import { streetLine, type PlatformContact } from './contact'

export type ContactAddress = { line1: string | null; city: string | null; state: string | null; postal: string | null }

const orNull = (v: string): string | null => (v.trim() === '' ? null : v.trim())

/** The address parts Admin > Contact keeps (street + suite as line1). Blank = null. */
export function contactAddress(contact: PlatformContact): ContactAddress {
  return { line1: orNull(streetLine(contact)), city: orNull(contact.city), state: orNull(contact.state), postal: orNull(contact.postal) }
}

/** The answer of GET /api/tocoloro/v1/contact. Every field may be null. */
export function contactApiBody(contact: PlatformContact, updatedAt: string | null) {
  return {
    company: orNull(contact.company),
    phone: orNull(contact.phone),
    email: orNull(contact.email),
    address: contactAddress(contact),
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
