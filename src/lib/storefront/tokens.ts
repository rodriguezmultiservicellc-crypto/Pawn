/**
 * Storefront API tokens (patches/0253, 0267). Pure.
 *
 * A token is `sf_live_` (a shop's website) or `sf_test_` (the SANDBOX — the
 * demo shop only, patches/0267) + 43 base64url characters (32 random bytes).
 * It is shown ONCE; the database keeps only its SHA-256 (hex) and its last 4
 * characters. A request carries it as `Authorization: Bearer <token>`.
 *
 * The prefix is a label for people: which shop a token may touch is decided
 * by the database (a test token exists only on the demo shop, a live one never
 * on it — storefront_tokens_guard), and test mode follows the SHOP, never the
 * prefix.
 */

import { createHash, randomBytes } from 'node:crypto'

export const TOKEN_PREFIX = 'sf_live_'
export const TEST_TOKEN_PREFIX = 'sf_test_'
export type TokenKind = 'live' | 'test'
const TOKEN_RE = /^sf_(live|test)_[A-Za-z0-9_-]{43}$/

export function hashStorefrontToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function makeStorefrontToken(kind: TokenKind = 'live'): { token: string; hash: string; hint: string } {
  const token = (kind === 'test' ? TEST_TOKEN_PREFIX : TOKEN_PREFIX) + randomBytes(32).toString('base64url')
  return { token, hash: hashStorefrontToken(token), hint: token.slice(-4) }
}

/** The token of a well-formed `Bearer sf_live_…` / `Bearer sf_test_…` header, or null. */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer +(\S+)$/i.exec((header ?? '').trim())
  return m && TOKEN_RE.test(m[1]) ? m[1] : null
}
