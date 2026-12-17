/**
 * The "review on our website" half of Promotional 2027 (rule 76), through
 * Tocoloro's reviews API on soljewelrysuite.com (channel T-11, 2026-12-17).
 * Pure — the requests are website-review-server.ts.
 *
 * - POST /api/reviews/v1/invites → a personal review link per store
 *   (`external_ref` = the Sol store id, `incentive: true` so the review shows
 *   the FTC disclosure). Asking again makes a NEW link and kills the old one,
 *   so Sol keeps one link per store (`promo_review_invites`) and asks again
 *   only when it is about to expire. 409 already_reviewed = the store has
 *   already reviewed.
 * - GET /api/reviews/v1/reviews?external_ref= → `reviewed`. TRUE as soon as the
 *   store submits, whatever the rating or status: the promo NEVER depends on
 *   what the review says (FTC 16 CFR 465). Never read `rating` / `status`.
 */

export const REVIEWS_DEFAULT_BASE = 'https://soljewelrysuite.com'
/** A stored link is asked for again this long before it expires. */
export const INVITE_RENEW_MS = 24 * 60 * 60 * 1000
export const INVITE_DAYS = 90

export type ReviewsConfig = { base: string; key: string }

/** SOL_REVIEWS_API_KEY (rvk_…) + optional SOL_REVIEWS_API_URL (https). null = not set up. */
export function reviewsConfig(env: Record<string, string | undefined>): ReviewsConfig | null {
  const key = env.SOL_REVIEWS_API_KEY?.trim()
  if (!key || !/^rvk_[A-Za-z0-9_-]{8,200}$/.test(key)) return null
  const raw = env.SOL_REVIEWS_API_URL?.trim() || REVIEWS_DEFAULT_BASE
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  return { base: url.origin, key }
}

/** A review link Sol may hand out: https, on the API's own host, under /review/ or /es/review/. */
export function cleanReviewLink(raw: unknown, base: string): string | null {
  if (typeof raw !== 'string' || raw.length > 500) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  if (url.host !== new URL(base).host) return null
  if (!/^\/(es\/)?review\/[A-Za-z0-9_-]{4,200}$/.test(url.pathname)) return null
  return url.toString()
}

export type InviteAnswer =
  | { kind: 'link'; url: string; expiresAt: string }
  | { kind: 'already_reviewed' }
  | { kind: 'failed'; reason: string }

/** Read POST /invites' answer. */
export function readInviteAnswer(status: number, body: unknown, base: string): InviteAnswer {
  const b = (body ?? {}) as Record<string, unknown>
  if (status === 409 && b.error === 'already_reviewed') return { kind: 'already_reviewed' }
  if (status !== 201) return { kind: 'failed', reason: `http_${status}${typeof b.error === 'string' ? `:${b.error.slice(0, 40)}` : ''}` }
  const url = cleanReviewLink(b.url, base)
  const expires = typeof b.expires_at === 'string' ? Date.parse(b.expires_at) : NaN
  if (!url) return { kind: 'failed', reason: 'bad_url' }
  if (!Number.isFinite(expires)) return { kind: 'failed', reason: 'bad_expires_at' }
  return { kind: 'link', url, expiresAt: new Date(expires).toISOString() }
}

export type StatusAnswer = { kind: 'ok'; reviewed: boolean } | { kind: 'failed'; reason: string }

/** Read GET /reviews' answer — only `reviewed`, never the rating or status. */
export function readStatusAnswer(status: number, body: unknown): StatusAnswer {
  if (status !== 200) return { kind: 'failed', reason: `http_${status}` }
  const reviewed = (body as Record<string, unknown> | null)?.reviewed
  if (typeof reviewed !== 'boolean') return { kind: 'failed', reason: 'bad_body' }
  return { kind: 'ok', reviewed }
}

/** May the stored link still be handed out? (not within a day of expiring) */
export function inviteUsable(row: { url: string; expires_at: string } | null, nowMs: number): boolean {
  if (!row) return false
  const exp = Date.parse(row.expires_at)
  return Number.isFinite(exp) && exp - nowMs > INVITE_RENEW_MS
}
