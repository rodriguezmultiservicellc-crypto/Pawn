/**
 * Storefront API tokens (patches/0253). Pure.
 *
 * A token is `sf_live_` + 43 base64url characters (32 random bytes). It is
 * shown to the owner ONCE; the database keeps only its SHA-256 (hex) and its
 * last 4 characters. A request carries it as `Authorization: Bearer <token>`.
 */

import { createHash, randomBytes } from 'node:crypto'

export const TOKEN_PREFIX = 'sf_live_'
const TOKEN_RE = /^sf_live_[A-Za-z0-9_-]{43}$/

export function hashStorefrontToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function makeStorefrontToken(): { token: string; hash: string; hint: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString('base64url')
  return { token, hash: hashStorefrontToken(token), hint: token.slice(-4) }
}

/** The token of a well-formed `Bearer sf_live_…` header, or null. */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer +(\S+)$/i.exec((header ?? '').trim())
  return m && TOKEN_RE.test(m[1]) ? m[1] : null
}
