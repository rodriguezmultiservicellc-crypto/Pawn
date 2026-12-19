'use server'

/**
 * Admin > Instagram (patches/0337, rule 91): SOL'S OWN Instagram accounts and
 * posts. Superadmin only. A post is photos + a caption, sent now or at a
 * time — no store and no piece. Every write is a database function run with
 * the service role AFTER requireSuperAdmin (the functions check the
 * superadmin again), and the SAME publish job as a store's posts sends it.
 */

import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { logPlatformAudit } from '@/lib/audit'
import { disconnectChannel, pickInstagramAccount } from '@/lib/social/channels-server'
import type { SocialError } from '@/lib/social/channels'
import { cleanCaption } from '@/lib/social/posts'
import { cleanPlatformPost, cleanSchedule, hashtagCount, HASHTAG_MAX, isPlatformPhotoPath, type PlatformPostError } from '@/lib/social/platform'
import { createPlatformPost, decidePlatformPost, removePlatformPhoto, reschedulePlatformPost } from '@/lib/social/platform-server'
import { kickSocialPublish } from '@/lib/social/publish-server'

const UUID = z.string().uuid()
const PATH = '/admin/social'

export type AccountActionResult = { ok: true } | { ok: false; error: SocialError }
export type PostActionResult = { ok: true; scheduledFor?: string | null } | { ok: false; error: PlatformPostError }

// ── Accounts ─────────────────────────────────────────────────────────────────

/** Which of the accounts shared at Meta is Sol's (always picked by hand). */
export async function pickPlatformAccountAction(channelId: string, accountId: string): Promise<AccountActionResult> {
  const { userId } = await requireSuperAdmin()
  if (!UUID.safeParse(channelId).success || !/^\d{1,64}$/.test(String(accountId))) return { ok: false, error: 'not_found' }
  const r = await pickInstagramAccount({ tenantId: null, userId, channelId, accountId })
  revalidatePath(PATH)
  return r
}

/** Disconnect an account, or drop a sign-in still waiting for its pick. */
export async function disconnectPlatformAccountAction(channelId: string): Promise<AccountActionResult> {
  const { userId } = await requireSuperAdmin()
  if (!UUID.safeParse(channelId).success) return { ok: false, error: 'not_found' }
  const r = await disconnectChannel({ tenantId: null, userId, channelId })
  revalidatePath(PATH)
  return r
}

// ── Posts ────────────────────────────────────────────────────────────────────

export async function createPlatformPostAction(input: { channelId: string; caption: string; paths: string[]; when: string | null; clientKey: string }): Promise<PostActionResult> {
  const { userId } = await requireSuperAdmin()
  const clean = cleanPlatformPost(input ?? {}, Date.now())
  if (!clean.ok) return clean
  const r = await createPlatformPost(userId, clean.value)
  if (!r.ok) return r
  await logPlatformAudit({
    userId,
    action: 'social_post_create',
    tableName: 'social_posts',
    changes: { record: r.id, channel: clean.value.channelId, photos: clean.value.paths.length, caption_length: clean.value.caption.length, scheduled_for: r.scheduledFor ?? null },
  })
  // Going out now: one short run instead of waiting for the next minute.
  if (!r.scheduledFor) after(() => kickSocialPublish())
  revalidatePath(PATH)
  return { ok: true, scheduledFor: r.scheduledFor ?? null }
}

const decideSchema = z.object({ postId: UUID, action: z.enum(['edit', 'cancel', 'retry']), caption: z.string().max(2300).nullable() })

export async function decidePlatformPostAction(input: z.input<typeof decideSchema>): Promise<PostActionResult> {
  const { userId } = await requireSuperAdmin()
  const parsed = decideSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'social_post_invalid' }
  const v = parsed.data
  let caption: string | null = null
  if (v.action === 'edit') {
    caption = cleanCaption(v.caption)
    if (!caption) return { ok: false, error: 'social_caption_invalid' }
    if (hashtagCount(caption) > HASHTAG_MAX) return { ok: false, error: 'too_many_hashtags' }
  }
  const r = await decidePlatformPost(userId, v.postId, v.action, caption)
  if (!r.ok) return r
  await logPlatformAudit({ userId, action: 'social_post_decide', tableName: 'social_posts', changes: { record: v.postId, action: v.action, caption_changed: caption != null } })
  if (v.action === 'retry') after(() => kickSocialPublish())
  revalidatePath(PATH)
  return { ok: true }
}

/** A new time for a post that has not gone out; `when` null = post it now. */
export async function reschedulePlatformPostAction(postId: string, when: string | null): Promise<PostActionResult> {
  const { userId } = await requireSuperAdmin()
  if (!UUID.safeParse(postId).success) return { ok: false, error: 'social_post_invalid' }
  const at = cleanSchedule(when, Date.now())
  if (!at.ok) return { ok: false, error: 'social_schedule_invalid' }
  const r = await reschedulePlatformPost(userId, postId, at.when)
  if (!r.ok) return r
  await logPlatformAudit({ userId, action: 'social_post_decide', tableName: 'social_posts', changes: { record: postId, action: 'reschedule', scheduled_for: r.scheduledFor ?? null } })
  if (!r.scheduledFor) after(() => kickSocialPublish())
  revalidatePath(PATH)
  return { ok: true, scheduledFor: r.scheduledFor ?? null }
}

/** A photo taken off the composer before posting (one a post uses is kept). */
export async function removePlatformPhotoAction(path: string): Promise<void> {
  await requireSuperAdmin()
  if (isPlatformPhotoPath(path)) await removePlatformPhoto(path)
}
