import 'server-only'

/**
 * Social posting S4 (patches/0337, rule 91): SOL'S OWN posts, made on Admin >
 * Instagram. A post is photos + a caption — no store and no piece.
 *
 * Call everything here AFTER requireSuperAdmin (the cron secret for the
 * sweep). Posts are rows of the SAME social_posts queue as a store's, with
 * tenant_id NULL, written ONLY by the database's functions and published by
 * the SAME job (publish-server.ts). The photos live in the private
 * `platform-social` bucket (service role only); Meta fetches them through
 * the signed JPEG route like a store's.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { sniffPictureType } from '@/lib/uploads/remote-pictures'
import { mediaSecret } from './media-link'
import { loadPlatformChannels, type PlatformChannelsView } from './channels-server'
import { postStatusOf, type PostStatus } from './posts'
import {
  PLATFORM_PHOTO_BYTES,
  PLATFORM_SOCIAL_BUCKET,
  isPlatformPhotoPath,
  platformPhotoPath,
  platformPostErrorOf,
  type PlatformPostError,
  type PlatformPostInput,
  type PlatformUploadError,
} from './platform'

type Admin = ReturnType<typeof createAdminClient>

export type PlatformPostView = {
  id: string
  channelId: string
  username: string | null
  status: PostStatus
  scheduledFor: string | null
  format: 'photo' | 'carousel'
  caption: string
  photoCount: number
  /** The main photo, signed for an hour. Null = it could not be signed. */
  thumbUrl: string | null
  permalink: string | null
  errorCode: string | null
  errorText: string | null
  attempts: number
  createdAt: string
  postedAt: string | null
}

export type PlatformSocialView = {
  channels: PlatformChannelsView
  /** The publish job can run: a public https address + the signing secret. */
  publishReady: boolean
  posts: PlatformPostView[]
  /** When this was read — what "scheduled" is judged against. */
  loadedAtMs: number
}

async function signed(admin: Admin, paths: string[], ttlSeconds: number): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (paths.length === 0) return out
  const { data, error } = await admin.storage.from(PLATFORM_SOCIAL_BUCKET).createSignedUrls(paths, ttlSeconds)
  if (error) return out
  for (const d of data ?? []) if (d.path && d.signedUrl && !d.error) out.set(d.path, d.signedUrl)
  return out
}

/** Admin > Instagram: Sol's accounts and its latest 200 posts. Throws on a failed read. */
export async function loadPlatformSocial(): Promise<PlatformSocialView> {
  const admin = createAdminClient()
  const [channels, posts] = await Promise.all([
    loadPlatformChannels(),
    admin
      .from('social_posts')
      .select(
        'id, channel_id, status, format, caption, permalink, error_code, error_text, attempts, created_at, posted_at, scheduled_for, channel:social_channels(account_name), media:social_post_media(position, storage_path)',
      )
      .is('tenant_id', null)
      .order('created_at', { ascending: false })
      .limit(200),
  ])
  if (posts.error) throw new Error(`loadPlatformSocial: ${posts.error.message}`)
  type Row = {
    id: string
    channel_id: string
    status: string
    format: string
    caption: string
    permalink: string | null
    error_code: string | null
    error_text: string | null
    attempts: number
    created_at: string
    posted_at: string | null
    scheduled_for: string | null
    channel: { account_name: string | null } | null
    media: Array<{ position: number; storage_path: string }> | null
  }
  const rows = (posts.data ?? []) as unknown as Row[]
  const mainOf = (r: Row) => [...(r.media ?? [])].sort((a, b) => a.position - b.position)[0]?.storage_path ?? null
  const thumbs = await signed(admin, [...new Set(rows.map(mainOf).filter((p): p is string => !!p))], 3600)
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() ?? ''
  return {
    channels,
    publishReady: /^https:\/\//.test(appUrl) && mediaSecret() !== null,
    loadedAtMs: Date.now(),
    posts: rows.map((r) => {
      const main = mainOf(r)
      return {
        id: r.id,
        channelId: r.channel_id,
        username: r.channel?.account_name ?? null,
        status: postStatusOf(r.status),
        scheduledFor: r.scheduled_for,
        format: r.format === 'carousel' ? 'carousel' : 'photo',
        caption: r.caption,
        photoCount: (r.media ?? []).length,
        thumbUrl: main ? (thumbs.get(main) ?? null) : null,
        permalink: r.permalink,
        errorCode: r.error_code,
        errorText: r.error_text,
        attempts: Number(r.attempts ?? 0),
        createdAt: r.created_at,
        postedAt: r.posted_at,
      }
    }),
  }
}

// ── Photos ───────────────────────────────────────────────────────────────────

/**
 * One photo from the composer. Its bytes decide what it is (JPG / PNG / WebP —
 * the browser already turned a phone's HEIC into a JPG); it is turned upright,
 * kept under 2,000 px and stored as a JPEG.
 */
export async function savePlatformPhoto(file: unknown): Promise<{ ok: true; path: string } | { ok: false; error: PlatformUploadError }> {
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: 'no_file' }
  if (file.size > PLATFORM_PHOTO_BYTES) return { ok: false, error: 'too_large' }
  const original = new Uint8Array(await file.arrayBuffer())
  if (!sniffPictureType(original)) return { ok: false, error: 'bad_type' }
  let jpeg: Buffer
  try {
    const sharp = (await import('sharp')).default
    jpeg = await sharp(original)
      .rotate()
      .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer()
  } catch (err) {
    console.error('[social.platform] photo', err instanceof Error ? err.message : err)
    return { ok: false, error: 'bad_type' }
  }
  const path = platformPhotoPath(crypto.randomUUID())
  const { error } = await createAdminClient().storage.from(PLATFORM_SOCIAL_BUCKET).upload(path, jpeg, { contentType: 'image/jpeg', upsert: false })
  if (error) {
    console.error('[social.platform] upload', error.message)
    return { ok: false, error: 'failed' }
  }
  return { ok: true, path }
}

/** A photo taken off the composer before posting. One a post already uses stays. */
export async function removePlatformPhoto(path: string): Promise<void> {
  if (!isPlatformPhotoPath(path)) return
  const admin = createAdminClient()
  const { count, error } = await admin.from('social_post_media').select('id', { count: 'exact', head: true }).is('tenant_id', null).eq('storage_path', path)
  if (error || (count ?? 0) > 0) return
  await admin.storage.from(PLATFORM_SOCIAL_BUCKET).remove([path])
}

/**
 * Photos uploaded more than a day ago that no post uses (a composer closed
 * half way). The daily job's housekeeping; never throws, and a failed read
 * removes NOTHING.
 */
export async function sweepPlatformPhotos(nowMs = Date.now()): Promise<number> {
  try {
    const admin = createAdminClient()
    const { data: files, error } = await admin.storage.from(PLATFORM_SOCIAL_BUCKET).list('platform', { limit: 1000, sortBy: { column: 'created_at', order: 'asc' } })
    if (error) return 0
    const old = (files ?? [])
      .filter((f) => f.created_at && Date.parse(f.created_at) < nowMs - 86_400_000)
      .map((f) => `platform/${f.name}`)
      .filter(isPlatformPhotoPath)
    if (old.length === 0) return 0
    const used = new Set<string>()
    for (let i = 0; i < old.length; i += 200) {
      const { data, error: usedErr } = await admin.from('social_post_media').select('storage_path').is('tenant_id', null).in('storage_path', old.slice(i, i + 200))
      if (usedErr) return 0
      for (const r of data ?? []) used.add(r.storage_path)
    }
    const orphans = old.filter((p) => !used.has(p))
    if (orphans.length === 0) return 0
    const { error: rmErr } = await admin.storage.from(PLATFORM_SOCIAL_BUCKET).remove(orphans)
    return rmErr ? 0 : orphans.length
  } catch (err) {
    console.error('[social.platform] sweep', err instanceof Error ? err.message : err)
    return 0
  }
}

// ── Posts (each write is a database function) ────────────────────────────────

export type PlatformPostResult = { ok: true; id?: string; scheduledFor?: string | null } | { ok: false; error: PlatformPostError }

/** Queue a post. `input` came through cleanPlatformPost. */
export async function createPlatformPost(userId: string, input: PlatformPostInput): Promise<PlatformPostResult> {
  const admin = createAdminClient()
  // Every photo must really be in storage: a path with no file gets no signed link.
  const found = await signed(admin, input.paths, 60)
  if (!input.paths.every((p) => found.has(p))) return { ok: false, error: 'photo_missing' }
  const { data, error } = await admin.rpc('social_post_create_platform', {
    p_actor: userId,
    p_channel: input.channelId,
    p_caption: input.caption,
    p_paths: input.paths,
    p_when: input.when as string,
    p_client_key: input.clientKey,
  })
  if (error || !data) return { ok: false, error: platformPostErrorOf(error?.message) }
  const d = data as { id: string; scheduled_for?: string | null }
  return { ok: true, id: d.id, scheduledFor: d.scheduled_for ?? null }
}

/** Edit the caption, cancel, or try a failed post again (p_tenant NULL = Sol's own). */
export async function decidePlatformPost(userId: string, postId: string, action: 'edit' | 'cancel' | 'retry', caption: string | null): Promise<PlatformPostResult> {
  const { data, error } = await createAdminClient().rpc('social_post_decide', {
    p_tenant: null as unknown as string,
    p_actor: userId,
    p_post: postId,
    p_action: action,
    p_caption: caption ?? '',
  })
  if (error || !data) return { ok: false, error: platformPostErrorOf(error?.message) }
  return { ok: true }
}

/** A new time for a post that has not gone out (`when` null = now). */
export async function reschedulePlatformPost(userId: string, postId: string, when: string | null): Promise<PlatformPostResult> {
  const { data, error } = await createAdminClient().rpc('social_post_reschedule', { p_actor: userId, p_post: postId, p_when: when as string })
  if (error || !data) return { ok: false, error: platformPostErrorOf(error?.message) }
  return { ok: true, scheduledFor: (data as { scheduled_for?: string | null }).scheduled_for ?? null }
}
