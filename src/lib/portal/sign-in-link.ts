/**
 * The link in a portal email (sign-in link, invite). Pure — tested.
 *
 * It points at /auth/confirm on the address the customer uses: the shop's
 * own portal address while live (patches/0273), else Sol's. /auth/confirm
 * checks the token on THAT host (so the session cookie is that host's),
 * then lands on `next` — a path on the same host (confirmLanding). It never
 * links to supabase.co (Eddy, 2026-12-09: those went to spam) and never
 * needs a redirect allow-list in Supabase.
 *
 * `tokenHash` = generateLink()'s properties.hashed_token (the same value as
 * the email templates' {{ .TokenHash }}).
 */

export type PortalLinkType = 'magiclink' | 'invite'

export function portalEmailLink(input: { origin: string; tokenHash: string; type: PortalLinkType; next: string }): string {
  const q = new URLSearchParams({ token_hash: input.tokenHash, type: input.type, next: input.next })
  return `${input.origin.replace(/\/+$/, '')}/auth/confirm?${q.toString()}`
}

/** generateLink()'s hashed token, wherever this SDK version puts it. */
export function hashedTokenOf(resp: unknown): string | null {
  const r = resp as {
    data?: { properties?: { hashed_token?: unknown }; data?: { properties?: { hashed_token?: unknown } } }
  } | null
  const v = r?.data?.properties?.hashed_token ?? r?.data?.data?.properties?.hashed_token
  return typeof v === 'string' && v ? v : null
}
