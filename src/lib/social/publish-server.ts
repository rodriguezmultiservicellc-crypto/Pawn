import 'server-only'

/**
 * Social posting S2 — the publish job (patches/0336, rule 91).
 *
 * The database owns the queue: social_post_claim hands out what is due (and a
 * post whose earlier run died), this file talks to Meta, and social_post_done
 * records how it ended. One post, in order:
 *
 *   1. the piece may still be posted (social_item_postable) — else cancelled
 *   2. a container per photo (carousel) and the post's own container, each
 *      SAVED before the next call (social_post_progress)
 *   3. the container's status — ALWAYS asked before publishing, so a publish
 *      whose answer was lost is never sent twice (PUBLISHED = it is out)
 *   4. media_publish, then the permalink (best effort)
 *
 * Meta fetches each photo from Sol by a signed link (posts.ts mediaUrl) that
 * only works while its post is being published. A token Meta refuses marks
 * the account "needs reconnect" and the post WAITS (nothing is lost).
 *
 * Checked against Meta's docs on 2026-12-19 (content-publishing, ig-user/media).
 * NOT yet seen working against Meta: no Meta app existed when this was written.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { readTenantSecret } from '@/lib/secrets/vault'
import { META_GRAPH } from './config'
import { socialTokenKind } from './channels'
import { metaGet, metaPost, type GraphResult } from './graph-server'
import { mediaSecret, mediaUrl } from './media-link'
import { createSocialPost } from './posts-server'

type Admin = ReturnType<typeof createAdminClient>

type Claimed = {
  id: string
  tenant_id: string
  channel_id: string
  account_ref: string
  inventory_item_id: string
  format: string
  caption: string
  container_ref: string | null
  attempts: number
}

export type PublishSummary = { claimed: number; posted: number; waiting: number; retried: number; failed: number; cancelled: number; autoQueued: number; skipped?: string }

type Outcome = 'posted' | 'wait' | 'retry' | 'failed' | 'cancelled'

async function done(
  admin: Admin,
  postId: string,
  outcome: Outcome,
  o: { mediaId?: string | null; permalink?: string | null; code?: string | null; text?: string | null; waitSeconds?: number; reset?: boolean } = {},
): Promise<Outcome> {
  const { error } = await admin.rpc('social_post_done', {
    p_post: postId,
    p_outcome: outcome,
    p_media_id: o.mediaId ?? '',
    p_permalink: o.permalink ?? '',
    p_error_code: o.code ?? '',
    p_error_text: o.text ?? '',
    p_wait_seconds: o.waitSeconds ?? 60,
    p_reset: o.reset ?? false,
  })
  // Not written: the lease runs out and the next run picks it up again.
  if (error) console.error('[social.publish] done failed', postId, error.message)
  return outcome
}

const idOf = (r: GraphResult): string | null => {
  if (!r.ok) return null
  const id = (r.json as { id?: unknown }).id
  return typeof id === 'string' && /^\d{1,64}$/.test(id) ? id : typeof id === 'number' ? String(id) : null
}

/** Meta's "you have posted too much" (not a failure of this post): wait an hour. */
function rateLimited(r: Extract<GraphResult, { ok: false }>): boolean {
  return r.code === 9 || r.subcode === 2207042 || r.subcode === 2207051
}

async function needsReconnect(admin: Admin, row: Claimed, reason: string) {
  const { error } = await admin
    .from('social_channels')
    .update({ status: 'needs_reconnect', status_reason: reason, checked_at: new Date().toISOString() })
    .eq('id', row.channel_id)
    .eq('tenant_id', row.tenant_id)
    .eq('status', 'connected')
  if (!error) {
    await logAudit({ tenantId: row.tenant_id, userId: null, action: 'social_channel_needs_reconnect', tableName: 'social_channels', recordId: row.channel_id, changes: { reason, from: 'publish' } })
  }
}

/** What a failed call to Meta means for the post. */
async function failed(admin: Admin, row: Claimed, r: Extract<GraphResult, { ok: false }>, step: string, opts: { reset?: boolean } = {}): Promise<Outcome> {
  if (r.failure === 'auth') {
    await needsReconnect(admin, row, 'token_refused')
    return done(admin, row.id, 'wait', { waitSeconds: 900 })
  }
  if (rateLimited(r)) return done(admin, row.id, 'wait', { waitSeconds: 3600 })
  console.warn('[social.publish]', step, row.id, r.failure, r.code, r.subcode, r.text)
  // A passing failure and a refusal both count as a try: the 5th one fails
  // the post, with Meta's reason kept for the queue.
  return done(admin, row.id, 'retry', { code: `${step}:${r.code ?? r.failure}`, text: r.text, reset: opts.reset })
}

async function publishOne(admin: Admin, row: Claimed, appUrl: string, secret: Buffer): Promise<Outcome> {
  // 1. May it still be posted? A failed check waits; it never posts blind.
  const why = await admin.rpc('social_item_postable', { p_tenant: row.tenant_id, p_item: row.inventory_item_id })
  if (why.error) return done(admin, row.id, 'wait', { waitSeconds: 120 })
  if (why.data != null) return done(admin, row.id, 'cancelled', { code: `item_${String(why.data).slice(0, 40)}` })

  const tok = await readTenantSecret(row.tenant_id, socialTokenKind(row.channel_id))
  if (!tok.ok) return done(admin, row.id, 'wait', { waitSeconds: 300 })
  if (!tok.value) {
    await needsReconnect(admin, row, 'token_missing')
    return done(admin, row.id, 'wait', { waitSeconds: 900 })
  }
  const token = tok.value
  const ig = `${META_GRAPH}/${row.account_ref}`

  const { data: media, error: mediaErr } = await admin
    .from('social_post_media')
    .select('id, position, container_ref')
    .eq('post_id', row.id)
    .order('position')
  if (mediaErr) return done(admin, row.id, 'wait', { waitSeconds: 120 })
  if (!media || media.length === 0) return done(admin, row.id, 'failed', { code: 'no_photo' })

  // 2. The containers, each saved before the next call.
  let container = row.container_ref
  if (!container) {
    const nowS = Math.floor(Date.now() / 1000)
    if (media.length === 1) {
      const r = await metaPost(`${ig}/media`, { image_url: mediaUrl(appUrl, secret, media[0].id, nowS), caption: row.caption }, token)
      container = idOf(r)
      if (!r.ok) return failed(admin, row, r, 'container')
    } else {
      const children: string[] = []
      for (const m of media) {
        let child = m.container_ref
        if (!child) {
          const r = await metaPost(`${ig}/media`, { image_url: mediaUrl(appUrl, secret, m.id, nowS), is_carousel_item: 'true' }, token)
          if (!r.ok) return failed(admin, row, r, 'photo')
          child = idOf(r)
          if (!child) return done(admin, row.id, 'retry', { code: 'photo:no_id' })
          await admin.rpc('social_post_progress', { p_post: row.id, p_container: '', p_media: [{ id: m.id, container: child }] })
        }
        children.push(child)
      }
      const r = await metaPost(`${ig}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption: row.caption }, token)
      container = idOf(r)
      // A parent Meta refuses may mean a child expired: start the photos over next time.
      if (!r.ok) return failed(admin, row, r, 'container', { reset: r.failure === 'refused' })
    }
    if (!container) return done(admin, row.id, 'retry', { code: 'container:no_id' })
    const saved = await admin.rpc('social_post_progress', { p_post: row.id, p_container: container, p_media: [] })
    // Not saved = a retry would make a second container; wait for the lease instead.
    if (saved.error) return 'wait'
  }

  // 3. Always ask before publishing.
  const st = await metaGet(`${META_GRAPH}/${container}?fields=status_code`, token)
  if (!st.ok) return failed(admin, row, st, 'status')
  const code = String((st.json as { status_code?: unknown }).status_code ?? '')
  if (code === 'PUBLISHED') {
    // An earlier publish went through and its answer was lost: it IS out.
    return finishPosted(admin, row, null, null)
  }
  if (code === 'IN_PROGRESS') return done(admin, row.id, 'wait', { waitSeconds: 60 })
  if (code !== 'FINISHED') return done(admin, row.id, 'retry', { code: `container_${code.toLowerCase().slice(0, 20) || 'unknown'}`, reset: true })

  // 4. Publish.
  const pub = await metaPost(`${ig}/media_publish`, { creation_id: container }, token)
  if (!pub.ok) return failed(admin, row, pub, 'publish')
  const mediaId = idOf(pub)
  let permalink: string | null = null
  if (mediaId) {
    const link = await metaGet(`${META_GRAPH}/${mediaId}?fields=permalink`, token)
    const p = link.ok ? (link.json as { permalink?: unknown }).permalink : null
    if (typeof p === 'string' && /^https:\/\/(www\.)?instagram\.com\//.test(p) && p.length <= 500) permalink = p
  }
  return finishPosted(admin, row, mediaId, permalink)
}

async function finishPosted(admin: Admin, row: Claimed, mediaId: string | null, permalink: string | null): Promise<Outcome> {
  await done(admin, row.id, 'posted', { mediaId, permalink })
  await logAudit({
    tenantId: row.tenant_id,
    userId: null,
    action: 'social_post_publish',
    tableName: 'social_posts',
    recordId: row.id,
    changes: { item: row.inventory_item_id, media_id: mediaId, permalink, format: row.format },
  })
  return 'posted'
}

/** "Post automatically": queue new pieces that may be posted. Never throws. */
async function autoQueue(admin: Admin): Promise<number> {
  const { data, error } = await admin.rpc('social_auto_candidates', { p_limit: 20 })
  if (error) {
    console.error('[social.publish] auto candidates', error.message)
    return 0
  }
  let n = 0
  for (const c of (data ?? []) as Array<{ tenant_id: string; inventory_item_id: string }>) {
    const r = await createSocialPost({ tenantId: c.tenant_id, userId: null, itemId: c.inventory_item_id, caption: null, source: 'auto', canManage: true })
    if (r.ok) n++
  }
  return n
}

/** One run of the job (the every-minute cron, and the kick after "Post"). */
export async function runSocialPublish(deadlineMs: number, opts: { auto?: boolean } = {}): Promise<PublishSummary> {
  const sum: PublishSummary = { claimed: 0, posted: 0, waiting: 0, retried: 0, failed: 0, cancelled: 0, autoQueued: 0 }
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '')
  const secret = mediaSecret()
  // Meta must be able to fetch the photos from a public https address.
  if (!appUrl || !/^https:\/\//.test(appUrl) || !secret) return { ...sum, skipped: 'not_set_up' }
  const admin = createAdminClient()
  if (opts.auto !== false) sum.autoQueued = await autoQueue(admin)

  while (Date.now() < deadlineMs) {
    const { data, error } = await admin.rpc('social_post_claim', { p_limit: 5, p_per_channel: 2 })
    if (error) throw new Error(`social_post_claim: ${error.message}`)
    const rows = (data ?? []) as Claimed[]
    if (rows.length === 0) break
    for (const row of rows) {
      sum.claimed++
      let outcome: Outcome
      try {
        outcome = await publishOne(admin, row, appUrl, secret)
      } catch (err) {
        console.error('[social.publish] crashed', row.id, err instanceof Error ? err.message : err)
        outcome = await done(admin, row.id, 'retry', { code: 'crashed' })
      }
      if (outcome === 'posted') sum.posted++
      else if (outcome === 'wait') sum.waiting++
      else if (outcome === 'retry') sum.retried++
      else if (outcome === 'failed') sum.failed++
      else sum.cancelled++
      if (Date.now() >= deadlineMs) break
    }
  }
  return sum
}

/** Right after someone presses Post: one short run for that store's queue. */
export async function kickSocialPublish(): Promise<void> {
  try {
    await runSocialPublish(Date.now() + 40_000, { auto: false })
  } catch (err) {
    console.error('[social.publish] kick', err instanceof Error ? err.message : err)
  }
}
