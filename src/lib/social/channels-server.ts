import 'server-only'

/**
 * Social posting S1 (patches/0335): a store's Instagram connection.
 *
 * social_channels has RLS on with NO policy: everything here uses the admin
 * client and is called AFTER the caller's check (owner / chain_admin of the
 * store for connect, pick and disconnect; the cron secret for the check), and
 * every query names the store (rule 8). The access token lives ONLY in Vault
 * (social_token:<channel id>) and is sent to Meta in the Authorization header
 * — never in a URL, a log, the audit log or the browser.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit } from '@/lib/audit'
import { readTenantSecret, setTenantSecret } from '@/lib/secrets/vault'
import { META_GRAPH, metaAppConfig } from './config'
import { channelStatusOf, readPendingAccounts, socialTokenKind, type ChannelStatus, type SharedAccount, type SocialError } from './channels'
import { graphFailure, readAccounts, readProfile, readToken, tokenUrl, type GraphFailure } from './oauth'

type Admin = ReturnType<typeof createAdminClient>

const TIMEOUT_MS = 15_000

type GraphResult = { ok: true; json: unknown } | { ok: false; failure: GraphFailure }

/** One GET to Meta. Never throws; never logs the URL (the code exchange
 *  carries the app secret) or the token. */
async function metaGet(url: string, token?: string): Promise<GraphResult> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'error',
      cache: 'no-store',
    })
    let json: unknown = null
    try {
      json = await res.json()
    } catch {
      json = null
    }
    if (res.ok && json && typeof json === 'object') return { ok: true, json }
    return { ok: false, failure: res.ok ? 'transient' : graphFailure(res.status, json) }
  } catch {
    return { ok: false, failure: 'transient' }
  }
}

const failureError = (f: GraphFailure): SocialError => (f === 'transient' ? 'meta_unreachable' : 'meta_refused')

// ── What the settings page shows ─────────────────────────────────────────────

export type SocialChannelView = {
  id: string
  status: ChannelStatus
  username: string | null
  pictureUrl: string | null
  pending: SharedAccount[]
  statusReason: string | null
  connectedAt: string | null
  checkedAt: string | null
  tokenExpiresAt: string | null
}

export type SocialView = {
  /** Admin > Tenants > Modules switch. */
  enabled: boolean
  /** Sol's Meta app is set up on the server (META_APP_ID …). */
  configured: boolean
  instagram: SocialChannelView | null
}

const CHANNEL_COLS =
  'id, tenant_id, kind, status, account_ref, account_name, picture_url, pending_accounts, status_reason, connected_at, checked_at, token_expires_at'

async function liveChannel(admin: Admin, tenantId: string) {
  const { data, error } = await admin
    .from('social_channels')
    .select(CHANNEL_COLS)
    .eq('tenant_id', tenantId)
    .eq('kind', 'instagram')
    .neq('status', 'disconnected')
    .maybeSingle()
  if (error) throw new Error(`social liveChannel: ${error.message}`)
  return data
}

/** Throws on a failed read (the page shows its error) — never "not connected". */
export async function loadSocialView(tenantId: string): Promise<SocialView> {
  const admin = createAdminClient()
  const { data: tenant, error } = await admin.from('tenants').select('has_social_posting').eq('id', tenantId).maybeSingle()
  if (error) throw new Error(`loadSocialView: ${error.message}`)
  const enabled = !!tenant?.has_social_posting
  const ch = enabled ? await liveChannel(admin, tenantId) : null
  return {
    enabled,
    configured: metaAppConfig() !== null,
    instagram: ch
      ? {
          id: ch.id,
          status: channelStatusOf(ch.status),
          username: ch.account_name,
          pictureUrl: ch.picture_url,
          pending: readPendingAccounts(ch.pending_accounts),
          statusReason: ch.status_reason,
          connectedAt: ch.connected_at,
          checkedAt: ch.checked_at,
          tokenExpiresAt: ch.token_expires_at,
        }
      : null,
  }
}

/** For the Settings hub card: null = the switch is off (no card). Never throws. */
export async function loadSocialHubState(tenantId: string, enabled: boolean): Promise<{ status: ChannelStatus | 'none'; username: string | null } | null> {
  if (!enabled) return null
  try {
    const ch = await liveChannel(createAdminClient(), tenantId)
    return ch ? { status: channelStatusOf(ch.status), username: ch.account_name } : { status: 'none', username: null }
  } catch {
    return { status: 'none', username: null }
  }
}

// ── Connect ──────────────────────────────────────────────────────────────────

export type ConnectResult = { ok: true; state: 'connected' | 'pick' | 'reconnected' } | { ok: false; error: SocialError }

async function switchOn(admin: Admin, tenantId: string): Promise<boolean> {
  const { data } = await admin.from('tenants').select('has_social_posting, is_active').eq('id', tenantId).maybeSingle()
  return !!data?.has_social_posting && !!data.is_active
}

/**
 * The owner came back from Meta with a code (the callback checked the state).
 * The code becomes a token (Vault only), Meta says which Instagram accounts
 * were shared, and:
 *   - the store already has this connection → its token is replaced (reconnect);
 *   - one account shared → connected;
 *   - several → the owner picks on the settings page (status pending).
 */
export async function finishInstagramOAuth(args: { tenantId: string; userId: string; code: string }): Promise<ConnectResult> {
  const cfg = metaAppConfig()
  if (!cfg) return { ok: false, error: 'not_set_up' }
  const admin = createAdminClient()
  if (!(await switchOn(admin, args.tenantId))) return { ok: false, error: 'switch_off' }

  const tok = await metaGet(tokenUrl(cfg, args.code))
  if (!tok.ok) return { ok: false, error: failureError(tok.failure) }
  const token = readToken(tok.json, Date.now())
  if (!token.ok) return { ok: false, error: 'meta_refused' }

  const acc = await metaGet(`${META_GRAPH}/me/assigned_instagram_accounts?fields=id,username`, token.accessToken)
  if (!acc.ok) return { ok: false, error: failureError(acc.failure) }
  const accounts = readAccounts(acc.json)
  if (accounts.length === 0) return { ok: false, error: 'no_accounts' }

  const existing = await liveChannel(admin, args.tenantId)
  if (existing && existing.status !== 'pending') {
    // Reconnect: only the SAME account (another one = disconnect first).
    if (!accounts.some((a) => a.id === existing.account_ref)) return { ok: false, error: 'already_connected' }
    const saved = await setTenantSecret(args.tenantId, socialTokenKind(existing.id), token.accessToken)
    if (!saved.ok) return { ok: false, error: 'generic' }
    const { error } = await admin
      .from('social_channels')
      .update({ status: 'connected', status_reason: null, token_expires_at: token.expiresAt, checked_at: new Date().toISOString() })
      .eq('id', existing.id)
      .eq('tenant_id', args.tenantId)
    if (error) return { ok: false, error: 'generic' }
    await logAudit({ tenantId: args.tenantId, userId: args.userId, action: 'social_channel_connect', tableName: 'social_channels', recordId: existing.id, changes: { kind: 'instagram', account: existing.account_name, reconnect: true } })
    return { ok: true, state: 'reconnected' }
  }
  // A pick that was never finished: closed, its token removed, and started again.
  if (existing) await closeChannel(admin, args.tenantId, args.userId, existing.id)

  const { data: row, error } = await admin
    .from('social_channels')
    .insert({ tenant_id: args.tenantId, kind: 'instagram', status: 'pending', pending_accounts: accounts, token_expires_at: token.expiresAt })
    .select('id')
    .single()
  if (error || !row) return { ok: false, error: error?.code === '23505' ? 'already_connected' : 'generic' }
  const saved = await setTenantSecret(args.tenantId, socialTokenKind(row.id), token.accessToken)
  if (!saved.ok) {
    await closeChannel(admin, args.tenantId, args.userId, row.id)
    return { ok: false, error: 'generic' }
  }
  if (accounts.length > 1) return { ok: true, state: 'pick' }
  const picked = await pickInstagramAccount({ tenantId: args.tenantId, userId: args.userId, channelId: row.id, accountId: accounts[0].id })
  return picked.ok ? { ok: true, state: 'connected' } : picked
}

/** The owner picks which shared account this store posts to. */
export async function pickInstagramAccount(args: { tenantId: string; userId: string; channelId: string; accountId: string }): Promise<{ ok: true } | { ok: false; error: SocialError }> {
  const admin = createAdminClient()
  if (!(await switchOn(admin, args.tenantId))) return { ok: false, error: 'switch_off' }
  const { data: ch, error } = await admin
    .from('social_channels')
    .select('id, status, pending_accounts')
    .eq('id', args.channelId)
    .eq('tenant_id', args.tenantId)
    .eq('kind', 'instagram')
    .maybeSingle()
  if (error) return { ok: false, error: 'generic' }
  if (!ch || ch.status !== 'pending') return { ok: false, error: 'not_found' }
  // Only an account Meta listed for this sign-in — never an id from the browser alone.
  const account = readPendingAccounts(ch.pending_accounts).find((a) => a.id === args.accountId)
  if (!account) return { ok: false, error: 'not_found' }

  const { count, error: takenErr } = await admin
    .from('social_channels')
    .select('id', { count: 'exact', head: true })
    .eq('kind', 'instagram')
    .eq('account_ref', account.id)
    .in('status', ['connected', 'needs_reconnect'])
  if (takenErr) return { ok: false, error: 'generic' }
  if ((count ?? 0) > 0) return { ok: false, error: 'account_taken' }

  const secret = await readTenantSecret(args.tenantId, socialTokenKind(ch.id))
  if (!secret.ok || !secret.value) return { ok: false, error: 'generic' }
  // The picture is nice to have: a failed read still connects, under the
  // username Meta already gave.
  const prof = await metaGet(`${META_GRAPH}/${account.id}?fields=username,profile_picture_url`, secret.value)
  if (!prof.ok && prof.failure === 'auth') return { ok: false, error: 'meta_refused' }
  const profile = prof.ok ? readProfile(prof.json) : null

  const now = new Date().toISOString()
  const { data: done, error: upErr } = await admin
    .from('social_channels')
    .update({
      status: 'connected',
      account_ref: account.id,
      account_name: profile?.username ?? account.username,
      picture_url: profile?.pictureUrl ?? null,
      pending_accounts: null,
      status_reason: null,
      connected_by: args.userId,
      connected_at: now,
      checked_at: now,
    })
    .eq('id', ch.id)
    .eq('tenant_id', args.tenantId)
    .eq('status', 'pending')
    .select('id')
  // The unique index is the real gate: two stores picking the same account at once.
  if (upErr) return { ok: false, error: upErr.code === '23505' ? 'account_taken' : 'generic' }
  if ((done ?? []).length === 0) return { ok: false, error: 'not_found' }
  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'social_channel_connect',
    tableName: 'social_channels',
    recordId: ch.id,
    changes: { kind: 'instagram', account: profile?.username ?? account.username, account_ref: account.id },
  })
  return { ok: true }
}

// ── Disconnect ───────────────────────────────────────────────────────────────

/** Token out of Vault FIRST (nothing can post with it), then the row. */
async function closeChannel(admin: Admin, tenantId: string, userId: string, channelId: string): Promise<boolean> {
  const cleared = await setTenantSecret(tenantId, socialTokenKind(channelId), null)
  if (!cleared.ok) return false
  const { error } = await admin
    .from('social_channels')
    .update({ status: 'disconnected', disconnected_at: new Date().toISOString(), disconnected_by: userId, pending_accounts: null })
    .eq('id', channelId)
    .eq('tenant_id', tenantId)
    .neq('status', 'disconnected')
  return !error
}

export async function disconnectChannel(args: { tenantId: string; userId: string; channelId: string }): Promise<{ ok: true } | { ok: false; error: SocialError }> {
  const admin = createAdminClient()
  const { data: ch, error } = await admin
    .from('social_channels')
    .select('id, kind, status, account_name')
    .eq('id', args.channelId)
    .eq('tenant_id', args.tenantId)
    .maybeSingle()
  if (error) return { ok: false, error: 'generic' }
  if (!ch || ch.status === 'disconnected') return { ok: false, error: 'not_found' }
  if (!(await closeChannel(admin, args.tenantId, args.userId, ch.id))) return { ok: false, error: 'generic' }
  await logAudit({
    tenantId: args.tenantId,
    userId: args.userId,
    action: 'social_channel_disconnect',
    tableName: 'social_channels',
    recordId: ch.id,
    changes: { kind: ch.kind, account: ch.account_name, was: ch.status },
  })
  return { ok: true }
}

// ── The daily check ──────────────────────────────────────────────────────────

export type CheckSummary = { checked: number; healthy: number; needsReconnect: number; unknown: number }

/**
 * Asks Meta for every connected account. A token Meta REFUSES (or one that is
 * gone / expired) marks the account "needs reconnect"; an answer brings it
 * back and refreshes the username and picture. A network error or anything
 * unclear changes NOTHING (rule 53: a failed read is not a refusal).
 */
export async function checkSocialChannels(nowMs = Date.now()): Promise<CheckSummary> {
  const admin = createAdminClient()
  const { data: rows, error } = await admin
    .from('social_channels')
    .select('id, tenant_id, kind, status, account_ref, account_name, token_expires_at')
    .in('status', ['connected', 'needs_reconnect'])
    .eq('kind', 'instagram')
    .not('tenant_id', 'is', null)
    .order('checked_at', { ascending: true, nullsFirst: true })
    .limit(500)
  if (error) throw new Error(`checkSocialChannels: ${error.message}`)
  const sum: CheckSummary = { checked: 0, healthy: 0, needsReconnect: 0, unknown: 0 }

  for (const ch of rows ?? []) {
    const tenantId = ch.tenant_id as string
    sum.checked++
    const now = new Date(nowMs).toISOString()
    const mark = async (reason: string) => {
      sum.needsReconnect++
      const { error: e } = await admin
        .from('social_channels')
        .update({ status: 'needs_reconnect', status_reason: reason, checked_at: now })
        .eq('id', ch.id)
        .eq('tenant_id', tenantId)
      if (!e && ch.status !== 'needs_reconnect') {
        await logAudit({ tenantId, userId: null, action: 'social_channel_needs_reconnect', tableName: 'social_channels', recordId: ch.id, changes: { account: ch.account_name, reason } })
      }
    }

    const secret = await readTenantSecret(tenantId, socialTokenKind(ch.id))
    if (!secret.ok) {
      sum.unknown++
      continue
    }
    if (!secret.value) {
      await mark('token_missing')
      continue
    }
    if (ch.token_expires_at && Date.parse(ch.token_expires_at) <= nowMs) {
      await mark('token_expired')
      continue
    }
    const res = await metaGet(`${META_GRAPH}/${ch.account_ref}?fields=username,profile_picture_url`, secret.value)
    if (!res.ok) {
      if (res.failure === 'auth') await mark('token_refused')
      else sum.unknown++
      continue
    }
    const profile = readProfile(res.json)
    sum.healthy++
    await admin
      .from('social_channels')
      .update({
        status: 'connected',
        status_reason: null,
        checked_at: now,
        ...(profile ? { account_name: profile.username, picture_url: profile.pictureUrl } : {}),
      })
      .eq('id', ch.id)
      .eq('tenant_id', tenantId)
  }
  return sum
}
