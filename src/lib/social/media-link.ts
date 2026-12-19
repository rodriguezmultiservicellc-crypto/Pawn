/**
 * Social posting (patches/0336): the signed link Meta fetches a post's photo
 * by. Server only in practice (node:crypto); kept apart from posts.ts so the
 * screens can import the caption rules.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

// ── The link Meta fetches a photo by ─────────────────────────────────────────
// Sol's photo bucket is private (rule 12) and Meta must fetch a public JPEG.
// The link is signed (HMAC over the photo row's id and an expiry) and the
// route also checks its post is being published right now.

export const MEDIA_LINK_SECONDS = 15 * 60

/** The signing key, derived from the server's cron secret (never sent anywhere). */
export function mediaSecret(env: Record<string, string | undefined> = process.env): Buffer | null {
  const base = env.CRON_SECRET?.trim()
  if (!base || base.length < 16) return null
  return createHmac('sha256', base).update('sol-social-media-v1').digest()
}

export function mediaSignature(secret: Buffer, mediaId: string, expS: number): string {
  return createHmac('sha256', secret).update(`${mediaId}.${expS}`).digest('hex')
}

export function mediaUrl(appUrl: string, secret: Buffer, mediaId: string, nowS: number): string {
  const exp = nowS + MEDIA_LINK_SECONDS
  return `${appUrl}/api/social/media/${mediaId}.jpg?e=${exp}&s=${mediaSignature(secret, mediaId, exp)}`
}

export function verifyMediaLink(secret: Buffer, mediaId: string, e: string | null, s: string | null, nowS: number): boolean {
  if (!/^[0-9a-f-]{36}$/i.test(mediaId) || !e || !s || !/^\d{9,11}$/.test(e) || !/^[0-9a-f]{64}$/.test(s)) return false
  const exp = Number(e)
  if (exp < nowS || exp > nowS + MEDIA_LINK_SECONDS + 60) return false
  const want = Buffer.from(mediaSignature(secret, mediaId, exp), 'hex')
  const got = Buffer.from(s, 'hex')
  return want.length === got.length && timingSafeEqual(want, got)
}
