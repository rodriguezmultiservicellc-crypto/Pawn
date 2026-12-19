import 'server-only'

/**
 * Social posting S2 (patches/0336): reads and decisions for the item page's
 * card and the queue page. social_settings / social_posts / social_post_media
 * have RLS on with NO policy: the admin client, AFTER the caller's permission
 * check, always naming the store (rule 8). Every write is a 0336 function.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { formatMoney } from '@/lib/format/money'
import { purityText } from '@/lib/spot-prices/purity'
import { channelStatusOf, type ChannelStatus } from './channels'
import {
  DEFAULT_SOCIAL_SETTINGS,
  buildCaption,
  itemRefusalOf,
  metalWord,
  postErrorOf,
  postStatusOf,
  weightText,
  type CaptionFacts,
  type ItemRefusal,
  type PostError,
  type PostStatus,
  type SocialMode,
  type SocialSettingsInput,
} from './posts'

type Admin = ReturnType<typeof createAdminClient>

export type PostingChannel = { id: string; status: ChannelStatus; username: string | null; postingOn: boolean }

/** The store's switch and its Instagram account. Throws on a failed read. */
export async function loadPostingState(admin: Admin, tenantId: string): Promise<{ enabled: boolean; channel: PostingChannel | null }> {
  const { data: tenant, error } = await admin.from('tenants').select('has_social_posting').eq('id', tenantId).maybeSingle()
  if (error) throw new Error(`loadPostingState: ${error.message}`)
  if (!tenant?.has_social_posting) return { enabled: false, channel: null }
  const { data: ch, error: chErr } = await admin
    .from('social_channels')
    .select('id, status, account_name, posting_on')
    .eq('tenant_id', tenantId)
    .eq('kind', 'instagram')
    .in('status', ['connected', 'needs_reconnect'])
    .maybeSingle()
  if (chErr) throw new Error(`loadPostingState channel: ${chErr.message}`)
  return { enabled: true, channel: ch ? { id: ch.id, status: channelStatusOf(ch.status), username: ch.account_name, postingOn: ch.posting_on } : null }
}

export async function loadSocialSettings(admin: Admin, tenantId: string): Promise<SocialSettingsInput> {
  const { data, error } = await admin
    .from('social_settings')
    .select('mode, caption_template, include_price, hashtags')
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (error) throw new Error(`loadSocialSettings: ${error.message}`)
  if (!data) return DEFAULT_SOCIAL_SETTINGS
  return { mode: data.mode as SocialMode, captionTemplate: data.caption_template, includePrice: data.include_price, hashtags: data.hashtags }
}

/** What a piece's caption is built from. Null = not this store's piece. */
async function captionFacts(admin: Admin, tenantId: string, itemId: string): Promise<CaptionFacts | null> {
  const [{ data: item, error }, { data: tenant, error: tErr }] = await Promise.all([
    admin.from('inventory_items').select('description, metal, karat, weight_grams, list_price, sku').eq('id', itemId).eq('tenant_id', tenantId).maybeSingle(),
    admin.from('tenants').select('name, dba, phone').eq('id', tenantId).maybeSingle(),
  ])
  if (error || tErr) throw new Error(`captionFacts: ${(error ?? tErr)?.message}`)
  if (!item) return null
  return {
    title: item.description ?? '',
    metal: metalWord(item.metal),
    karat: purityText(item.metal, item.karat),
    weight: weightText(item.weight_grams == null ? null : Number(item.weight_grams)),
    price: item.list_price == null ? '' : formatMoney(Number(item.list_price)),
    sku: item.sku ?? '',
    store_name: tenant?.dba?.trim() || tenant?.name || '',
    store_phone: tenant?.phone ?? '',
  }
}

/** The caption the store's template gives this piece (the clerk may edit it). */
export async function defaultCaption(admin: Admin, tenantId: string, itemId: string): Promise<string | null> {
  const [facts, settings] = await Promise.all([captionFacts(admin, tenantId, itemId), loadSocialSettings(admin, tenantId)])
  if (!facts) return null
  return buildCaption(settings.captionTemplate, facts, { includePrice: settings.includePrice, hashtags: settings.hashtags })
}

export type PostView = {
  id: string
  itemId: string
  itemTitle: string
  sku: string | null
  status: PostStatus
  format: 'photo' | 'carousel'
  source: 'manual' | 'auto'
  caption: string
  permalink: string | null
  errorCode: string | null
  errorText: string | null
  attempts: number
  createdAt: string
  postedAt: string | null
}

const POST_COLS =
  'id, inventory_item_id, status, format, source, caption, permalink, error_code, error_text, attempts, created_at, posted_at, item:inventory_items(description, sku)'

function toView(r: Record<string, unknown>): PostView {
  const item = r.item as { description: string | null; sku: string | null } | null
  return {
    id: r.id as string,
    itemId: r.inventory_item_id as string,
    itemTitle: item?.description ?? '—',
    sku: item?.sku ?? null,
    status: postStatusOf(r.status),
    format: r.format === 'carousel' ? 'carousel' : 'photo',
    source: r.source === 'auto' ? 'auto' : 'manual',
    caption: r.caption as string,
    permalink: (r.permalink as string | null) ?? null,
    errorCode: (r.error_code as string | null) ?? null,
    errorText: (r.error_text as string | null) ?? null,
    attempts: Number(r.attempts ?? 0),
    createdAt: r.created_at as string,
    postedAt: (r.posted_at as string | null) ?? null,
  }
}

export type ItemSocialView = {
  username: string | null
  needsReconnect: boolean
  postingOn: boolean
  /** Why this piece cannot be posted now; null = it can. */
  refusal: ItemRefusal | 'unknown' | null
  caption: string
  photoCount: number
  /** Queue for approval and this person cannot approve: it waits for a manager. */
  waitsForApproval: boolean
  posts: PostView[]
}

/** The item page's card. Null = nothing to show (switch off / not connected). */
export async function loadItemSocial(tenantId: string, itemId: string, canManage: boolean): Promise<ItemSocialView | null> {
  const admin = createAdminClient()
  const state = await loadPostingState(admin, tenantId)
  if (!state.enabled || !state.channel) return null
  const [why, caption, settings, photos, posts] = await Promise.all([
    admin.rpc('social_item_postable', { p_tenant: tenantId, p_item: itemId }),
    defaultCaption(admin, tenantId, itemId),
    loadSocialSettings(admin, tenantId),
    admin.from('inventory_item_photos').select('id', { count: 'exact', head: true }).eq('item_id', itemId).eq('tenant_id', tenantId).is('deleted_at', null),
    admin.from('social_posts').select(POST_COLS).eq('tenant_id', tenantId).eq('inventory_item_id', itemId).order('created_at', { ascending: false }).limit(5),
  ])
  if (posts.error) throw new Error(`loadItemSocial posts: ${posts.error.message}`)
  return {
    username: state.channel.username,
    needsReconnect: state.channel.status === 'needs_reconnect',
    postingOn: state.channel.postingOn,
    // A failed check is "unknown" — never "it can be posted".
    refusal: why.error ? 'unknown' : why.data == null ? null : (itemRefusalOf(why.data) ?? 'unknown'),
    caption: caption ?? '',
    photoCount: Math.min(photos.count ?? 0, 10),
    waitsForApproval: settings.mode === 'queue' && !canManage,
    posts: (posts.data ?? []).map((r) => toView(r as unknown as Record<string, unknown>)),
  }
}

export type QueueView = { channel: PostingChannel | null; settings: SocialSettingsInput; posts: PostView[]; postedToday: number }

/** The queue page: the latest 300 posts and how many went out in 24 hours. */
export async function loadSocialQueue(tenantId: string): Promise<QueueView | null> {
  const admin = createAdminClient()
  const state = await loadPostingState(admin, tenantId)
  if (!state.enabled) return null
  const since = new Date(Date.now() - 24 * 3600_000).toISOString()
  const [settings, posts, today] = await Promise.all([
    loadSocialSettings(admin, tenantId),
    admin.from('social_posts').select(POST_COLS).eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(300),
    admin.from('social_posts').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'posted').gt('posted_at', since),
  ])
  if (posts.error) throw new Error(`loadSocialQueue: ${posts.error.message}`)
  return {
    channel: state.channel,
    settings,
    posts: (posts.data ?? []).map((r) => toView(r as unknown as Record<string, unknown>)),
    postedToday: today.count ?? 0,
  }
}

// ── Writes (each one a 0336 function) ────────────────────────────────────────

export type PostResult = { ok: true; id?: string; status?: PostStatus } | { ok: false; error: PostError; detail?: string | null }

/**
 * Queue a piece. `caption` null = the store's template. The store's mode
 * decides whether it goes out or waits for a manager: "Queue for approval"
 * holds a post made by someone who cannot approve.
 */
export async function createSocialPost(args: {
  tenantId: string
  userId: string | null
  itemId: string
  caption: string | null
  source: 'manual' | 'auto'
  canManage: boolean
}): Promise<PostResult> {
  const admin = createAdminClient()
  let caption = args.caption
  let mode: SocialMode
  try {
    mode = (await loadSocialSettings(admin, args.tenantId)).mode
    if (caption == null) caption = await defaultCaption(admin, args.tenantId, args.itemId)
  } catch {
    return { ok: false, error: 'failed' }
  }
  if (!caption) return { ok: false, error: 'social_caption_invalid' }
  const status = mode === 'queue' && !args.canManage && args.source === 'manual' ? 'pending_approval' : 'queued'
  const { data, error } = await admin.rpc('social_post_create', {
    p_tenant: args.tenantId,
    p_actor: args.userId as string,
    p_item: args.itemId,
    p_caption: caption,
    p_status: status,
    p_source: args.source,
  })
  if (error || !data) return { ok: false, ...postErrorOf(error?.message) }
  return { ok: true, id: (data as { id: string }).id, status }
}

export async function decideSocialPost(args: {
  tenantId: string
  userId: string
  postId: string
  action: 'approve' | 'edit' | 'cancel' | 'retry'
  caption: string | null
}): Promise<PostResult & { itemId?: string }> {
  const { data, error } = await createAdminClient().rpc('social_post_decide', {
    p_tenant: args.tenantId,
    p_actor: args.userId,
    p_post: args.postId,
    p_action: args.action,
    p_caption: args.caption ?? '',
  })
  if (error || !data) return { ok: false, ...postErrorOf(error?.message) }
  return { ok: true, itemId: (data as { item: string }).item }
}

export async function saveSocialSettings(tenantId: string, userId: string, v: SocialSettingsInput): Promise<{ ok: true; oldMode: string | null } | { ok: false; error: PostError }> {
  const { data, error } = await createAdminClient().rpc('social_settings_save', {
    p_tenant: tenantId,
    p_actor: userId,
    p_mode: v.mode,
    p_template: v.captionTemplate,
    p_include_price: v.includePrice,
    p_hashtags: v.hashtags,
  })
  if (error) return { ok: false, error: postErrorOf(error.message).error }
  return { ok: true, oldMode: (data as { old_mode: string | null } | null)?.old_mode ?? null }
}
