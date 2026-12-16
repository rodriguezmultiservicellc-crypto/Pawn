import 'server-only'

/**
 * Settings → Online store → Websites reads (patches/0253, 0254). Service
 * role after the owner check of the page (the tables have no policy); never
 * the token hash, never the webhook secret (Vault). A failed read throws
 * (rule 53).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { sitePiecesOf, type SitePieces } from './pieces'
import { siteStyleOf, type SiteStyle } from './styles'
import { isBuildResult, type BuildResult } from './builder'
import { CONNECTION_FAILURE_LOOKBACK_MS, siteConnectionState, type SiteConnection } from './connection'

export type SettingsToken = {
  id: string
  hint: string
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

export type SettingsSite = {
  id: string
  name: string
  hosts: string[]
  orderPageTemplate: string | null
  productPageTemplate: string | null
  createdAt: string
  tokens: SettingsToken[]
  /** The website's style (patches/0256). */
  style: SiteStyle
  /** Which pieces the website shows (patches/0259). */
  pieces: SitePieces
  webhookUrl: string | null
  /** Who set the address on file: the owner here, or the website itself through the API (patches/0260). */
  webhookSetBy: 'owner' | 'site' | null
  webhookSecretSetAt: string | null
  /** Pings given up in the last 24 hours. */
  failed24h: number
  lastDeliveredAt: string | null
  /** Turned off because the shop's Sol subscription ended (patches/0257). */
  billingSuspendedAt: string | null
  /** Sol's approval to go live (patches/0265). */
  approval: SiteApproval
  /** owner = connected by hand; builder = made by "Create my website" (patches/0268). */
  origin: 'owner' | 'builder' | 'sandbox'
  /** Builder websites (patches/0269): the last call's result, the address the builder answered. */
  builder: { result: BuildResult | null; resultAt: string | null; url: string | null; address: 'live' | 'pending' | null } | null
  /** The card's one status line (siteConnectionState, Eddy 2026-12-16). */
  connection: SiteConnection
}

/**
 * Sol's approval of a website (patches/0265): `pending` (asked = requestedAt
 * set; not asked yet = null), `approved`, or `declined` (with Sol's reason —
 * also a withdrawn approval).
 */
export type SiteApproval = {
  state: 'pending' | 'approved' | 'declined'
  requestedAt: string | null
  decidedAt: string | null
  declineReason: string | null
}

export function siteApprovalOf(row: {
  approval: string
  approval_requested_at: string | null
  approval_decided_at: string | null
  approval_decline_reason: string | null
}): SiteApproval {
  const state = row.approval === 'approved' || row.approval === 'declined' ? row.approval : 'pending'
  return {
    state,
    requestedAt: row.approval_requested_at,
    decidedAt: row.approval_decided_at,
    declineReason: state === 'declined' ? row.approval_decline_reason : null,
  }
}

type Admin = ReturnType<typeof createAdminClient>

/** How many public pieces each "Pieces on this website" choice shows right now (patches/0259). */
export type PieceCounts = Record<SitePieces, number>

export async function loadPieceCounts(tenantId: string): Promise<PieceCounts> {
  const { data, error } = await createAdminClient().rpc('storefront_site_piece_counts', { p_tenant_id: tenantId })
  if (error) throw new Error(`storefront_site_piece_counts: ${error.message}`)
  const row = data?.[0]
  return { all: Number(row?.o_all ?? 0), with_photos: Number(row?.o_with_photos ?? 0) }
}

async function deliveryStats(admin: Admin, tenantId: string, siteId: string) {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const [{ count, error: cErr }, { data: last, error: lErr }] = await Promise.all([
    admin
      .from('storefront_events')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('site_id', siteId)
      .gte('failed_at', since),
    admin
      .from('storefront_events')
      .select('delivered_at')
      .eq('tenant_id', tenantId)
      .eq('site_id', siteId)
      .not('delivered_at', 'is', null)
      .order('delivered_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  if (cErr || lErr) throw new Error(`storefront_events: ${cErr?.message ?? lErr?.message}`)
  const lastDeliveredAt = last?.delivered_at ?? null
  // The card's status line (siteConnectionState): the earliest first try of an
  // update Sol has not delivered (retrying or given up), after the last one it
  // did deliver — and at most a week back.
  const lookbackMs = Date.now() - CONNECTION_FAILURE_LOOKBACK_MS
  const deliveredMs = lastDeliveredAt ? Date.parse(lastDeliveredAt) : NaN
  const after = new Date(Number.isFinite(deliveredMs) && deliveredMs > lookbackMs ? deliveredMs : lookbackMs).toISOString()
  const { data: failing, error: fErr } = await admin
    .from('storefront_events')
    .select('first_tried_at')
    .eq('tenant_id', tenantId)
    .eq('site_id', siteId)
    .is('delivered_at', null)
    .not('first_tried_at', 'is', null)
    .gt('first_tried_at', after)
    .order('first_tried_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (fErr) throw new Error(`storefront_events: ${fErr.message}`)
  return { failed24h: count ?? 0, lastDeliveredAt, failingSince: failing?.first_tried_at ?? null }
}

export async function loadSitesForSettings(tenantId: string): Promise<SettingsSite[]> {
  const admin = createAdminClient()
  const { data: sites, error } = await admin
    .from('storefront_sites')
    .select('id, name, hosts, order_page_template, product_page_template, created_at, webhook_url, webhook_secret_set_at, webhook_set_by, style, style_variation, pieces, billing_suspended_at, approval, approval_requested_at, approval_decided_at, approval_decline_reason, origin, builder_result, builder_result_at, builder_url, builder_address')
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  const ids = (sites ?? []).map((s) => s.id)
  let tokens: Array<{
    id: string
    site_id: string
    token_hint: string
    created_at: string
    last_used_at: string | null
    revoked_at: string | null
  }> = []
  if (ids.length) {
    const r = await admin
      .from('storefront_tokens')
      .select('id, site_id, token_hint, created_at, last_used_at, revoked_at')
      .eq('tenant_id', tenantId)
      .in('site_id', ids)
      .order('created_at', { ascending: false })
    if (r.error) throw new Error(`storefront_tokens: ${r.error.message}`)
    tokens = r.data ?? []
  }
  // A store has at most 5 sites (STOREFRONT_LIMITS.sitesPerShop).
  const stats = await Promise.all(ids.map((id) => deliveryStats(admin, tenantId, id)))
  return (sites ?? []).map((s, i) => ({
    id: s.id,
    name: s.name,
    hosts: s.hosts ?? [],
    orderPageTemplate: s.order_page_template,
    productPageTemplate: s.product_page_template,
    createdAt: s.created_at,
    tokens: tokens
      .filter((k) => k.site_id === s.id)
      .map((k) => ({
        id: k.id,
        hint: k.token_hint,
        createdAt: k.created_at,
        lastUsedAt: k.last_used_at,
        revokedAt: k.revoked_at,
      })),
    style: siteStyleOf(s),
    pieces: sitePiecesOf(s.pieces),
    webhookUrl: s.webhook_url,
    webhookSetBy: s.webhook_set_by === 'site' || s.webhook_set_by === 'owner' ? s.webhook_set_by : null,
    webhookSecretSetAt: s.webhook_secret_set_at,
    billingSuspendedAt: s.billing_suspended_at,
    approval: siteApprovalOf(s),
    origin: s.origin === 'builder' || s.origin === 'sandbox' ? s.origin : 'owner',
    builder:
      s.origin === 'builder'
        ? {
            result: isBuildResult(s.builder_result) ? s.builder_result : null,
            resultAt: s.builder_result_at,
            url: s.builder_url,
            address: s.builder_address === 'live' || s.builder_address === 'pending' ? s.builder_address : null,
          }
        : null,
    failed24h: stats[i].failed24h,
    lastDeliveredAt: stats[i].lastDeliveredAt,
    connection: siteConnectionState({
      hasLiveToken: tokens.some((k) => k.site_id === s.id && !k.revoked_at),
      hasWebhook: !!s.webhook_url,
      suspended: !!s.billing_suspended_at,
      lastDeliveredAt: stats[i].lastDeliveredAt,
      failingSince: stats[i].failingSince,
    }),
  }))
}
