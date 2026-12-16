'use server'

/**
 * Publish pieces to a sales channel / take them off (patches/0275) — the
 * Inventory list's bulk "Publish to…" / "Remove from…" and the item page.
 * Permission 'integrations.channels' (managers by default). The database
 * decides what may go out (channel_listings_publish: only what the public
 * view shows); the outbox sends it, and the pieces are pushed at once.
 */

import { after } from 'next/server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { getCtx } from '@/lib/supabase/ctx'
import { requirePermission } from '@/lib/supabase/guards'
import { logAudit } from '@/lib/audit'
import { publishPieces, removePieces } from '@/lib/channels/channels-server'
import { kickChannelOutbox } from '@/lib/channels/outbox-server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX = 500

export type ChannelPublishResult =
  | { ok: true; published: number; already: number; skipped: number }
  | { ok: false; error: 'channel_not_connected' | 'too_many_items' | 'generic' }
export type ChannelRemoveResult = { ok: true; removed: number } | { ok: false; error: 'too_many_items' | 'generic' }

async function guard() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const { userId } = await requirePermission(ctx.tenantId, 'integrations.channels')
  return { tenantId: ctx.tenantId, userId }
}

function cleanIds(channelId: unknown, itemIds: unknown): { channelId: string; itemIds: string[] } | 'bad' | 'too_many' {
  if (typeof channelId !== 'string' || !UUID.test(channelId) || !Array.isArray(itemIds)) return 'bad'
  const ids = [...new Set(itemIds.filter((x): x is string => typeof x === 'string' && UUID.test(x)))]
  if (ids.length === 0) return 'bad'
  if (ids.length > MAX) return 'too_many'
  return { channelId, itemIds: ids }
}

export async function publishToChannelAction(channelId: string, itemIds: string[]): Promise<ChannelPublishResult> {
  const g = await guard()
  const clean = cleanIds(channelId, itemIds)
  if (clean === 'too_many') return { ok: false, error: 'too_many_items' }
  if (clean === 'bad') return { ok: false, error: 'generic' }
  try {
    const r = await publishPieces({ tenantId: g.tenantId, channelId: clean.channelId, itemIds: clean.itemIds, userId: g.userId })
    await logAudit({
      tenantId: g.tenantId,
      userId: g.userId,
      action: 'channel_publish',
      tableName: 'channel_listings',
      recordId: clean.channelId,
      changes: { asked: clean.itemIds.length, ...r },
    })
    if (r.published > 0) after(() => kickChannelOutbox(g.tenantId))
    revalidatePath('/inventory')
    return { ok: true, ...r }
  } catch (e) {
    const msg = e instanceof Error ? e.message : ''
    if (msg.includes('channel_not_connected')) return { ok: false, error: 'channel_not_connected' }
    if (msg.includes('too_many_items')) return { ok: false, error: 'too_many_items' }
    console.error('[channels.publish]', g.tenantId, msg)
    return { ok: false, error: 'generic' }
  }
}

export async function removeFromChannelAction(channelId: string, itemIds: string[]): Promise<ChannelRemoveResult> {
  const g = await guard()
  const clean = cleanIds(channelId, itemIds)
  if (clean === 'too_many') return { ok: false, error: 'too_many_items' }
  if (clean === 'bad') return { ok: false, error: 'generic' }
  try {
    const removed = await removePieces({ tenantId: g.tenantId, channelId: clean.channelId, itemIds: clean.itemIds, userId: g.userId })
    await logAudit({
      tenantId: g.tenantId,
      userId: g.userId,
      action: 'channel_remove',
      tableName: 'channel_listings',
      recordId: clean.channelId,
      changes: { asked: clean.itemIds.length, removed },
    })
    if (removed > 0) after(() => kickChannelOutbox(g.tenantId))
    revalidatePath('/inventory')
    return { ok: true, removed }
  } catch (e) {
    const msg = e instanceof Error ? e.message : ''
    if (msg.includes('too_many_items')) return { ok: false, error: 'too_many_items' }
    console.error('[channels.remove]', g.tenantId, msg)
    return { ok: false, error: 'generic' }
  }
}
