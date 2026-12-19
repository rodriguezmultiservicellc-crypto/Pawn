'use server'

/**
 * Social posting S2 (patches/0336, rule 91): post a piece to the store's
 * Instagram, and run the queue.
 *
 *   postItemAction            'inventory.social_post'  (manager + clerk)
 *   decidePostAction          'inventory.social_manage' (manager): approve,
 *                             edit the caption, cancel, retry
 *   saveSocialSettingsAction  'inventory.social_manage'
 *
 * Every write is a 0336 function run with the service role after the check;
 * the store is the active one, never the browser's. What may be posted is
 * the database's decision (social_item_postable), again when it publishes.
 */

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { hasPermission, requirePermission } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import { cleanCaption, cleanSettings, type PostError } from '@/lib/social/posts'
import { createSocialPost, decideSocialPost, saveSocialSettings } from '@/lib/social/posts-server'
import { kickSocialPublish } from '@/lib/social/publish-server'

const UUID = z.string().uuid()

export type SocialPostActionResult = { ok: true; status?: string } | { ok: false; error: PostError; detail?: string | null }

async function scope(key: 'inventory.social_post' | 'inventory.social_manage') {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requirePermission(ctx.tenantId, key)
  return { tenantId: ctx.tenantId, userId }
}

function refresh(itemId?: string | null) {
  revalidatePath('/inventory/social')
  if (itemId) revalidatePath(`/inventory/${itemId}`)
}

export async function postItemAction(input: { itemId: string; caption: string }): Promise<SocialPostActionResult> {
  const { tenantId, userId } = await scope('inventory.social_post')
  if (!UUID.safeParse(input?.itemId).success) return { ok: false, error: 'social_post_invalid' }
  const caption = cleanCaption(input.caption)
  if (!caption) return { ok: false, error: 'social_caption_invalid' }
  const canManage = await hasPermission(tenantId, 'inventory.social_manage')
  const r = await createSocialPost({ tenantId, userId, itemId: input.itemId, caption, source: 'manual', canManage })
  if (!r.ok) return r
  await logAudit({
    tenantId,
    userId,
    action: 'social_post_create',
    tableName: 'social_posts',
    recordId: r.id ?? input.itemId,
    changes: { item: input.itemId, status: r.status, caption_length: caption.length },
  })
  // Going out now: one short run instead of waiting for the next minute.
  if (r.status === 'queued') after(() => kickSocialPublish())
  refresh(input.itemId)
  return { ok: true, status: r.status }
}

const decideSchema = z.object({
  postId: UUID,
  action: z.enum(['approve', 'edit', 'cancel', 'retry']),
  caption: z.string().max(2300).nullable(),
})

export async function decidePostAction(input: z.input<typeof decideSchema>): Promise<SocialPostActionResult> {
  const { tenantId, userId } = await scope('inventory.social_manage')
  const parsed = decideSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'social_post_invalid' }
  const v = parsed.data
  let caption: string | null = null
  if (v.caption != null && v.caption.trim() !== '') {
    caption = cleanCaption(v.caption)
    if (!caption) return { ok: false, error: 'social_caption_invalid' }
  }
  if (v.action === 'edit' && !caption) return { ok: false, error: 'social_caption_invalid' }
  const r = await decideSocialPost({ tenantId, userId, postId: v.postId, action: v.action, caption })
  if (!r.ok) return r
  await logAudit({
    tenantId,
    userId,
    action: 'social_post_decide',
    tableName: 'social_posts',
    recordId: v.postId,
    changes: { action: v.action, caption_changed: caption != null },
  })
  if (v.action === 'approve' || v.action === 'retry') after(() => kickSocialPublish())
  refresh(r.itemId)
  return { ok: true }
}

export async function saveSocialSettingsAction(input: { mode: string; captionTemplate: string; includePrice: boolean; hashtags: string }): Promise<SocialPostActionResult> {
  const { tenantId, userId } = await scope('inventory.social_manage')
  const clean = cleanSettings(input ?? {})
  if (!clean.ok) return { ok: false, error: clean.error, detail: clean.detail ?? null }
  const r = await saveSocialSettings(tenantId, userId, clean.value)
  if (!r.ok) return r
  await logAudit({
    tenantId,
    userId,
    action: 'social_settings_save',
    tableName: 'social_settings',
    recordId: tenantId,
    changes: { old_mode: r.oldMode, mode: clean.value.mode, include_price: clean.value.includePrice, hashtags: clean.value.hashtags, template_length: clean.value.captionTemplate.length },
  })
  refresh()
  return { ok: true }
}
