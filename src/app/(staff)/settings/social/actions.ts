'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { disconnectChannel, pickInstagramAccount } from '@/lib/social/channels-server'
import type { SocialError } from '@/lib/social/channels'

/**
 * Settings → Instagram (patches/0335). Owner / chain_admin — an outside
 * account is a login, like Websites and Shopify (rule 56): not a permission
 * key. The store is the active store, never the browser's.
 */
async function owner(): Promise<{ tenantId: string; userId: string }> {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requireOwner(ctx.tenantId)
  return { tenantId: ctx.tenantId, userId }
}

export type SocialActionResult = { ok: true } | { ok: false; error: SocialError }

function done(r: SocialActionResult): SocialActionResult {
  revalidatePath('/settings/social')
  revalidatePath('/settings')
  return r
}

/** Several accounts were shared at Meta: this store posts to this one. */
export async function pickInstagramAccountAction(channelId: string, accountId: string): Promise<SocialActionResult> {
  const { tenantId, userId } = await owner()
  if (!z.string().uuid().safeParse(channelId).success || !/^\d{1,64}$/.test(String(accountId))) return { ok: false, error: 'not_found' }
  return done(await pickInstagramAccount({ tenantId, userId, channelId, accountId }))
}

export async function disconnectSocialChannelAction(channelId: string): Promise<SocialActionResult> {
  const { tenantId, userId } = await owner()
  if (!z.string().uuid().safeParse(channelId).success) return { ok: false, error: 'not_found' }
  return done(await disconnectChannel({ tenantId, userId, channelId }))
}
