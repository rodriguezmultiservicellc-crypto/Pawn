import 'server-only'

/**
 * Social posting S1 (patches/0335) + S4 (patches/0337): Instagram connections.
 *
 * An account is a STORE's (social_channels.tenant_id) or SOL's OWN (tenant_id
 * NULL — connected on Admin > Instagram). Every function here says whose with
 * an `Owner`: the store's id, or null for Sol.
 *
 * social_channels has RLS on with NO policy: everything here uses the admin
 * client and is called AFTER the caller's check (owner / chain_admin of the
 * store; the superadmin for Sol's own; the cron secret for the check), and
 * every query names whose row it is (rule 8). The access token lives ONLY in
 * Vault (social_token:<channel id> — the store's secrets, or platform_secrets
 * for Sol's) and is sent to Meta in the Authorization header — never in a
 * URL, a log, the audit log or the browser.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { logAudit, logPlatformAudit, type AuditAction } from '@/lib/audit'
import { readPlatformSecret, readTenantSecret, setPlatformSecret, setTenantSecret } from '@/lib/secrets/vault'
import { META_GRAPH, metaAppConfig } from './config'
import { channelStatusOf, readPendingAccounts, socialTokenKind, type ChannelStatus, type SharedAccount, type SocialError } from './channels'
import { readAccounts, readProfile, readToken, tokenUrl, type GraphFailure } from './oauth'
import { metaGet } from './graph-server'

type Admin = ReturnType<typeof createAdminClient>

/** Whose account: a store's id, or null = Sol's own (Admin > Instagram). */
export type Owner = string | null

const failureError = (f: GraphFailure): SocialError => (f === 'transient' ? 'meta_unreachable' : 'meta_refused')

/** Rule 8 for a table whose rows are a store's or Sol's own (tenant_id NULL). */
function ownedBy<Q extends { eq(column: 'tenant_id', value: string): Q; is(column: 'tenant_id', value: null): Q }>(q: Q, owner: Owner): Q {
  return owner ? q.eq('tenant_id', owner) : q.is('tenant_id', null)
}

// ── The token, and the audit row, by owner ───────────────────────────────────

export function readChannelToken(owner: Owner, channelId: string): Promise<{ ok: true; value: string | null } | { ok: false }> {
  const kind = socialTokenKind(channelId)
  return owner ? readTenantSecret(owner, kind) : readPlatformSecret(kind)
}

/** value null = remove it. */
async function saveChannelToken(owner: Owner, channelId: string, value: string | null): Promise<boolean> {
  const kind = socialTokenKind(channelId)
  const r = owner ? await setTenantSecret(owner, kind, value) : await setPlatformSecret(kind, value)
  return r.ok
}

/** A store's audit row, or a platform row (no store) for Sol's own accounts and posts. */
export async function auditSocial(
  owner: Owner,
  userId: string | null,
  action: AuditAction,
  tableName: 'social_channels' | 'social_posts',
  recordId: string,
  changes: Record<string, unknown>,
): Promise<void> {
  if (owner) await logAudit({ tenantId: owner, userId, action, tableName, recordId, changes })
  else await logPlatformAudit({ userId, action, tableName, changes: { ...changes, record: recordId } })
}

/** The publish job and the daily check found Meta refusing the token. */
export async function markNeedsReconnect(admin: Admin, owner: Owner, channelId: string, reason: string, from: 'publish' | 'check', account?: string | null): Promise<void> {
  const { data, error } = await ownedBy(
    admin
      .from('social_channels')
      .update({ status: 'needs_reconnect', status_reason: reason, checked_at: new Date().toISOString() })
      .eq('id', channelId)
      .eq('status', 'connected'),
    owner,
  ).select('id')
  // Already marked (or no longer connected): nothing new to record.
  if (error || (data ?? []).length === 0) return
  await auditSocial(owner, null, 'social_channel_needs_reconnect', 'social_channels', channelId, { reason, from, ...(account ? { account } : {}) })
}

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

type ChannelRow = {
  id: string
  status: string
  account_name: string | null
  picture_url: string | null
  pending_accounts: unknown
  status_reason: string | null
  connected_at: string | null
  checked_at: string | null
  token_expires_at: string | null
}

function channelView(ch: ChannelRow): SocialChannelView {
  return {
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
}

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
  return { enabled, configured: metaAppConfig() !== null, instagram: ch ? channelView(ch) : null }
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

/** Sol's own accounts (Admin > Instagram): the connected ones, and a sign-in still waiting for its pick. */
export type PlatformChannelsView = { configured: boolean; accounts: SocialChannelView[]; pending: SocialChannelView | null }

/** Throws on a failed read. Call AFTER requireSuperAdmin. */
export async function loadPlatformChannels(): Promise<PlatformChannelsView> {
  const { data, error } = await createAdminClient()
    .from('social_channels')
    .select(CHANNEL_COLS)
    .is('tenant_id', null)
    .eq('kind', 'instagram')
    .neq('status', 'disconnected')
    .order('connected_at', { ascending: true, nullsFirst: false })
  if (error) throw new Error(`loadPlatformChannels: ${error.message}`)
  const views = (data ?? []).map(channelView)
  return {
    configured: metaAppConfig() !== null,
    accounts: views.filter((v) => v.status !== 'pending'),
    pending: views.find((v) => v.status === 'pending') ?? null,
  }
}

// ── Connect ──────────────────────────────────────────────────────────────────

export type ConnectResult = { ok: true; state: 'connected' | 'pick' | 'reconnected' } | { ok: false; error: SocialError }

async function switchOn(admin: Admin, tenantId: string): Promise<boolean> {
  const { data } = await admin.from('tenants').select('has_social_posting, is_active').eq('id', tenantId).maybeSingle()
  return !!data?.has_social_posting && !!data.is_active
}

/** The code becomes a token, and Meta says which Instagram accounts were shared. */
async function exchangeCode(code: string): Promise<{ ok: true; accessToken: string; expiresAt: string | null; accounts: SharedAccount[] } | { ok: false; error: SocialError }> {
  const cfg = metaAppConfig()
  if (!cfg) return { ok: false, error: 'not_set_up' }
  const tok = await metaGet(tokenUrl(cfg, code))
  if (!tok.ok) return { ok: false, error: failureError(tok.failure) }
  const token = readToken(tok.json, Date.now())
  if (!token.ok) return { ok: false, error: 'meta_refused' }
  const acc = await metaGet(`${META_GRAPH}/me/assigned_instagram_accounts?fields=id,username`, token.accessToken)
  if (!acc.ok) return { ok: false, error: failureError(acc.failure) }
  const accounts = readAccounts(acc.json)
  if (accounts.length === 0) return { ok: false, error: 'no_accounts' }
  return { ok: true, accessToken: token.accessToken, expiresAt: token.expiresAt, accounts }
}

/** The same account signed in again: its token is replaced and it is connected again. */
async function reconnect(admin: Admin, owner: Owner, userId: string, ch: { id: string; account_name: string | null }, accessToken: string, expiresAt: string | null): Promise<boolean> {
  if (!(await saveChannelToken(owner, ch.id, accessToken))) return false
  const { error } = await ownedBy(
    admin
      .from('social_channels')
      .update({ status: 'connected', status_reason: null, token_expires_at: expiresAt, checked_at: new Date().toISOString() })
      .eq('id', ch.id),
    owner,
  )
  if (error) return false
  await auditSocial(owner, userId, 'social_channel_connect', 'social_channels', ch.id, { kind: 'instagram', account: ch.account_name, reconnect: true })
  return true
}

/** A row waiting for its pick, holding the token of this sign-in. */
async function openPending(admin: Admin, owner: Owner, userId: string, accounts: SharedAccount[], accessToken: string, expiresAt: string | null): Promise<{ ok: true; id: string } | { ok: false; error: SocialError }> {
  const { data: row, error } = await admin
    .from('social_channels')
    .insert({ tenant_id: owner, kind: 'instagram', status: 'pending', pending_accounts: accounts, token_expires_at: expiresAt })
    .select('id')
    .single()
  if (error || !row) return { ok: false, error: error?.code === '23505' ? 'already_connected' : 'generic' }
  if (!(await saveChannelToken(owner, row.id, accessToken))) {
    await closeChannel(admin, owner, userId, row.id)
    return { ok: false, error: 'generic' }
  }
  return { ok: true, id: row.id }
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
  if (!metaAppConfig()) return { ok: false, error: 'not_set_up' }
  const admin = createAdminClient()
  if (!(await switchOn(admin, args.tenantId))) return { ok: false, error: 'switch_off' }
  const got = await exchangeCode(args.code)
  if (!got.ok) return got

  const existing = await liveChannel(admin, args.tenantId)
  if (existing && existing.status !== 'pending') {
    // Reconnect: only the SAME account (another one = disconnect first).
    if (!got.accounts.some((a) => a.id === existing.account_ref)) return { ok: false, error: 'already_connected' }
    return (await reconnect(admin, args.tenantId, args.userId, existing, got.accessToken, got.expiresAt)) ? { ok: true, state: 'reconnected' } : { ok: false, error: 'generic' }
  }
  // A pick that was never finished: closed, its token removed, and started again.
  if (existing) await closeChannel(admin, args.tenantId, args.userId, existing.id)

  const row = await openPending(admin, args.tenantId, args.userId, got.accounts, got.accessToken, got.expiresAt)
  if (!row.ok) return row
  if (got.accounts.length > 1) return { ok: true, state: 'pick' }
  const picked = await pickInstagramAccount({ tenantId: args.tenantId, userId: args.userId, channelId: row.id, accountId: got.accounts[0].id })
  return picked.ok ? { ok: true, state: 'connected' } : picked
}

/**
 * The same, for SOL'S OWN accounts (Admin > Instagram, patches/0337). Sol may
 * hold several accounts, and the person signing in usually shares accounts
 * that are NOT Sol's (their own store's), so nothing is connected by itself:
 *   - an account of Sol's that came back in this sign-in → its token is
 *     replaced (reconnect);
 *   - accounts nobody has connected → the superadmin PICKS one on the page
 *     (always, even when there is only one);
 *   - an account a store has connected is left out (an account is one owner's).
 */
export async function finishPlatformOAuth(args: { userId: string; code: string }): Promise<ConnectResult> {
  const got = await exchangeCode(args.code)
  if (!got.ok) return got
  const admin = createAdminClient()

  const { data: live, error } = await admin
    .from('social_channels')
    .select('id, tenant_id, account_ref, account_name')
    .eq('kind', 'instagram')
    .in('status', ['connected', 'needs_reconnect'])
    .in('account_ref', got.accounts.map((a) => a.id))
  if (error) return { ok: false, error: 'generic' }
  let reconnected = 0
  for (const ch of live ?? []) {
    if (ch.tenant_id === null && (await reconnect(admin, null, args.userId, ch, got.accessToken, got.expiresAt))) reconnected++
  }
  const taken = new Set((live ?? []).map((c) => c.account_ref))
  const fresh = got.accounts.filter((a) => !taken.has(a.id))

  // An earlier sign-in still waiting for its pick is closed (its token removed).
  const { data: waiting, error: waitErr } = await admin.from('social_channels').select('id').is('tenant_id', null).eq('kind', 'instagram').eq('status', 'pending')
  if (waitErr) return { ok: false, error: 'generic' }
  for (const w of waiting ?? []) await closeChannel(admin, null, args.userId, w.id)

  if (fresh.length === 0) return reconnected > 0 ? { ok: true, state: 'reconnected' } : { ok: false, error: 'account_taken' }
  const row = await openPending(admin, null, args.userId, fresh, got.accessToken, got.expiresAt)
  return row.ok ? { ok: true, state: 'pick' } : row
}

/** The owner (a store) or the superadmin (Sol's own, tenantId null) picks which shared account to post to. */
export async function pickInstagramAccount(args: { tenantId: Owner; userId: string; channelId: string; accountId: string }): Promise<{ ok: true } | { ok: false; error: SocialError }> {
  const admin = createAdminClient()
  const owner = args.tenantId
  if (owner && !(await switchOn(admin, owner))) return { ok: false, error: 'switch_off' }
  const { data: ch, error } = await ownedBy(
    admin.from('social_channels').select('id, status, pending_accounts').eq('id', args.channelId).eq('kind', 'instagram'),
    owner,
  ).maybeSingle()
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

  const secret = await readChannelToken(owner, ch.id)
  if (!secret.ok || !secret.value) return { ok: false, error: 'generic' }
  // The picture is nice to have: a failed read still connects, under the
  // username Meta already gave.
  const prof = await metaGet(`${META_GRAPH}/${account.id}?fields=username,profile_picture_url`, secret.value)
  if (!prof.ok && prof.failure === 'auth') return { ok: false, error: 'meta_refused' }
  const profile = prof.ok ? readProfile(prof.json) : null

  const now = new Date().toISOString()
  const { data: done, error: upErr } = await ownedBy(
    admin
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
      .eq('status', 'pending'),
    owner,
  ).select('id')
  // The unique index is the real gate: two owners picking the same account at once.
  if (upErr) return { ok: false, error: upErr.code === '23505' ? 'account_taken' : 'generic' }
  if ((done ?? []).length === 0) return { ok: false, error: 'not_found' }
  await auditSocial(owner, args.userId, 'social_channel_connect', 'social_channels', ch.id, {
    kind: 'instagram',
    account: profile?.username ?? account.username,
    account_ref: account.id,
  })
  return { ok: true }
}

// ── Disconnect ───────────────────────────────────────────────────────────────

/** Token out of Vault FIRST (nothing can post with it), then the row. */
async function closeChannel(admin: Admin, owner: Owner, userId: string, channelId: string): Promise<boolean> {
  if (!(await saveChannelToken(owner, channelId, null))) return false
  // What was still waiting to go out on it is cancelled (patches/0336; p_tenant
  // NULL = Sol's own posts, patches/0337).
  const { error: cancelErr } = await admin.rpc('social_posts_cancel_channel', { p_tenant: owner as string, p_channel: channelId, p_actor: userId })
  if (cancelErr) console.error('[social] cancel waiting posts', cancelErr.message)
  const { error } = await ownedBy(
    admin
      .from('social_channels')
      .update({ status: 'disconnected', disconnected_at: new Date().toISOString(), disconnected_by: userId, pending_accounts: null })
      .eq('id', channelId)
      .neq('status', 'disconnected'),
    owner,
  )
  return !error
}

export async function disconnectChannel(args: { tenantId: Owner; userId: string; channelId: string }): Promise<{ ok: true } | { ok: false; error: SocialError }> {
  const admin = createAdminClient()
  const owner = args.tenantId
  const { data: ch, error } = await ownedBy(admin.from('social_channels').select('id, kind, status, account_name').eq('id', args.channelId), owner).maybeSingle()
  if (error) return { ok: false, error: 'generic' }
  if (!ch || ch.status === 'disconnected') return { ok: false, error: 'not_found' }
  if (!(await closeChannel(admin, owner, args.userId, ch.id))) return { ok: false, error: 'generic' }
  await auditSocial(owner, args.userId, 'social_channel_disconnect', 'social_channels', ch.id, { kind: ch.kind, account: ch.account_name, was: ch.status })
  return { ok: true }
}

// ── The daily check ──────────────────────────────────────────────────────────

export type CheckSummary = { checked: number; healthy: number; needsReconnect: number; unknown: number }

/**
 * Asks Meta for every connected account — the stores' and Sol's own. A token
 * Meta REFUSES (or one that is gone / expired) marks the account "needs
 * reconnect"; an answer brings it back and refreshes the username and
 * picture. A network error or anything unclear changes NOTHING (rule 53: a
 * failed read is not a refusal).
 */
export async function checkSocialChannels(nowMs = Date.now()): Promise<CheckSummary> {
  const admin = createAdminClient()
  const { data: rows, error } = await admin
    .from('social_channels')
    .select('id, tenant_id, kind, status, account_ref, account_name, token_expires_at')
    .in('status', ['connected', 'needs_reconnect'])
    .eq('kind', 'instagram')
    .order('checked_at', { ascending: true, nullsFirst: true })
    .limit(500)
  if (error) throw new Error(`checkSocialChannels: ${error.message}`)
  const sum: CheckSummary = { checked: 0, healthy: 0, needsReconnect: 0, unknown: 0 }

  for (const ch of rows ?? []) {
    const owner: Owner = ch.tenant_id
    sum.checked++
    const now = new Date(nowMs).toISOString()
    const mark = async (reason: string) => {
      sum.needsReconnect++
      if (ch.status === 'connected') return markNeedsReconnect(admin, owner, ch.id, reason, 'check', ch.account_name)
      // Still refused: only the reason and the time move.
      await ownedBy(admin.from('social_channels').update({ status_reason: reason, checked_at: now }).eq('id', ch.id), owner)
    }

    const secret = await readChannelToken(owner, ch.id)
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
    await ownedBy(
      admin
        .from('social_channels')
        .update({
          status: 'connected',
          status_reason: null,
          checked_at: now,
          ...(profile ? { account_name: profile.username, picture_url: profile.pictureUrl } : {}),
        })
        .eq('id', ch.id),
      owner,
    )
  }
  return sum
}
