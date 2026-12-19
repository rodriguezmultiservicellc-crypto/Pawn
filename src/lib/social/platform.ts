/**
 * Social posting S4 (patches/0337): SOL'S OWN posts, made on Admin > Instagram.
 * A post is photos + a caption, sent now or at a time the superadmin picks —
 * no store, no piece of inventory. Pure: what the composer and the server
 * both check. The DATABASE checks again (social_post_create_platform) and
 * owns the queue — the same queue and publish job as a store's posts.
 */

import { CAPTION_MAX, HASHTAG_MAX, POST_ERRORS, cleanCaption, type PostStatus } from './posts'

/** The private bucket of Sol's own post photos (service role only). */
export const PLATFORM_SOCIAL_BUCKET = 'platform-social' as const

/** Instagram takes up to 10 photos in one carousel (also social_post_media.position 0–9). */
export const PLATFORM_PHOTO_MAX = 10
/** What the upload route accepts per photo (the bucket's own limit — change both). */
export const PLATFORM_PHOTO_BYTES = 4 * 1024 * 1024
/** How far ahead a post may be scheduled (also in social_post_create_platform — change both). */
export const SCHEDULE_MAX_DAYS = 180

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Where a photo is kept. The same shape is checked by the database — change both. */
export function platformPhotoPath(id: string): string {
  return `platform/${id}.jpg`
}

export function isPlatformPhotoPath(p: unknown): p is string {
  return typeof p === 'string' && p.startsWith('platform/') && p.endsWith('.jpg') && UUID.test(p.slice(9, -4))
}

/** How many #hashtags a caption holds (Instagram refuses more than 30). */
export function hashtagCount(caption: string): number {
  return (String(caption ?? '').match(/#[\p{L}\p{N}_]+/gu) ?? []).length
}

/**
 * When a post should go out, from what the composer sent (an ISO moment, or
 * nothing). null = now: nothing picked, or a time that is already here (a
 * minute of slack for the trip to the server).
 */
export function cleanSchedule(raw: unknown, nowMs: number): { ok: true; when: string | null } | { ok: false } {
  if (raw == null || raw === '') return { ok: true, when: null }
  if (typeof raw !== 'string' || raw.length > 40) return { ok: false }
  const ms = Date.parse(raw)
  if (!Number.isFinite(ms)) return { ok: false }
  if (ms <= nowMs + 60_000) return { ok: true, when: null }
  if (ms > nowMs + SCHEDULE_MAX_DAYS * 86_400_000) return { ok: false }
  return { ok: true, when: new Date(ms).toISOString() }
}

export type PlatformPostInput = {
  /** Which of Sol's accounts. */
  channelId: string
  caption: string
  /** The uploaded photos in order, main photo first. */
  paths: string[]
  /** ISO moment, or null = now. */
  when: string | null
  /** The composer's own id for this press of Post: twice = one post. */
  clientKey: string
}

/** What the screens translate: the composer's own refusals and the database's. */
export const PLATFORM_POST_ERRORS = [
  ...POST_ERRORS,
  'social_photos_invalid',
  'social_schedule_invalid',
  'social_not_superadmin',
  'too_many_hashtags',
  'photo_missing',
  'failed',
] as const
export type PlatformPostError = (typeof PLATFORM_POST_ERRORS)[number]

/** 'social_post_changed:posted' → 'social_post_changed'; anything unknown → 'failed'. */
export function platformPostErrorOf(message: string | null | undefined): PlatformPostError {
  const code = (message ?? '').split(':')[0].trim()
  return (PLATFORM_POST_ERRORS as ReadonlyArray<string>).includes(code) ? (code as PlatformPostError) : 'failed'
}

export function cleanPlatformPost(
  raw: { channelId?: unknown; caption?: unknown; paths?: unknown; when?: unknown; clientKey?: unknown },
  nowMs: number,
): { ok: true; value: PlatformPostInput } | { ok: false; error: PlatformPostError } {
  if (typeof raw.channelId !== 'string' || !UUID.test(raw.channelId)) return { ok: false, error: 'social_post_invalid' }
  if (typeof raw.clientKey !== 'string' || !UUID.test(raw.clientKey)) return { ok: false, error: 'social_post_invalid' }
  const caption = cleanCaption(raw.caption)
  if (!caption) return { ok: false, error: 'social_caption_invalid' }
  if (hashtagCount(caption) > HASHTAG_MAX) return { ok: false, error: 'too_many_hashtags' }
  const paths = Array.isArray(raw.paths) ? raw.paths : []
  if (paths.length < 1 || paths.length > PLATFORM_PHOTO_MAX || !paths.every(isPlatformPhotoPath) || new Set(paths).size !== paths.length) {
    return { ok: false, error: 'social_photos_invalid' }
  }
  const when = cleanSchedule(raw.when, nowMs)
  if (!when.ok) return { ok: false, error: 'social_schedule_invalid' }
  return { ok: true, value: { channelId: raw.channelId, caption, paths: paths as string[], when: when.when, clientKey: raw.clientKey } }
}

/** How a post reads in the list: a queued post whose time has not come is "scheduled". */
export type PlatformPostState = 'scheduled' | 'queued' | 'publishing' | 'posted' | 'failed' | 'cancelled'

export function platformPostState(status: PostStatus, scheduledFor: string | null, nowMs: number): PlatformPostState {
  if (status === 'pending_approval') return 'queued'
  if (status === 'queued' && scheduledFor && Date.parse(scheduledFor) > nowMs) return 'scheduled'
  return status
}

export const PLATFORM_UPLOAD_ERRORS = ['forbidden', 'no_file', 'too_large', 'bad_type', 'failed'] as const
export type PlatformUploadError = (typeof PLATFORM_UPLOAD_ERRORS)[number]

export { CAPTION_MAX, HASHTAG_MAX }
