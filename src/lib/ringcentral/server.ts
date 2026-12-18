import 'server-only'

/**
 * RingCentral phone system for one store (patches/0324, rule 85). Everything
 * here uses the service role AFTER the caller checked: owner / chain_admin for
 * the setup (Settings → Phone system), 'customers.softphone' for the caller
 * look-up, the verification token for the webhook.
 */

import { randomBytes } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { loadConfiguredSecretKinds, readTenantSecret, setTenantSecret } from '@/lib/secrets/vault'
import { logAudit } from '@/lib/audit'
import { appBaseUrl } from '@/lib/store/orders'
import { callerKey, cleanRcClientId, compactSecret, looksLikeJwt, type RcCallEvent } from './events'
import { rcCreateCallSubscription, rcDeleteSubscription, rcIdentity, type RcError } from './api-server'

export function rcWebhookUrl(tenantId: string): string {
  return `${appBaseUrl()}/api/webhooks/ringcentral/${tenantId}`
}

export type PhoneSystemView = {
  enabled: boolean
  clientId: string | null
  secretSet: boolean
  jwtSet: boolean
  /** Who the JWT signed in as at the last successful check. */
  identity: string | null
  loggingOn: boolean
  loggingExpiresAt: string | null
}

export async function loadPhoneSystemView(tenantId: string): Promise<PhoneSystemView | null> {
  const [{ data, error }, kinds] = await Promise.all([
    createAdminClient()
      .from('tenants')
      .select('has_phone_system, ringcentral_client_id, ringcentral_identity, ringcentral_subscription_id, ringcentral_subscription_expires_at')
      .eq('id', tenantId)
      .maybeSingle(),
    loadConfiguredSecretKinds(tenantId),
  ])
  if (error || !data) return null
  return {
    enabled: data.has_phone_system,
    clientId: data.ringcentral_client_id,
    secretSet: kinds.has('ringcentral_client_secret'),
    jwtSet: kinds.has('ringcentral_jwt'),
    identity: data.ringcentral_identity,
    loggingOn: !!data.ringcentral_subscription_id,
    loggingExpiresAt: data.ringcentral_subscription_expires_at,
  }
}

export type PhoneSystemError = RcError | 'off' | 'not_found' | 'bad_client_id' | 'bad_jwt' | 'logging_on' | 'failed'
export type PhoneSystemResult = { ok: true; identity?: string | null; expiresAt?: string | null } | { ok: false; error: PhoneSystemError; detail?: string }

async function tenantRow(tenantId: string) {
  const { data, error } = await createAdminClient()
    .from('tenants')
    .select('has_phone_system, ringcentral_client_id, ringcentral_subscription_id')
    .eq('id', tenantId)
    .maybeSingle()
  return error ? null : data
}

/** Check the credentials with RingCentral and keep who they sign in as. */
export async function checkPhoneSystem(tenantId: string): Promise<PhoneSystemResult> {
  const r = await rcIdentity(tenantId)
  const admin = createAdminClient()
  if (!r.ok) {
    await admin.from('tenants').update({ ringcentral_identity: null }).eq('id', tenantId)
    return { ok: false, error: r.error, detail: r.detail }
  }
  const { error } = await admin.from('tenants').update({ ringcentral_identity: r.identity }).eq('id', tenantId)
  if (error) return { ok: false, error: 'failed' }
  return { ok: true, identity: r.identity }
}

/**
 * Save the store's RingCentral credentials. A blank secret / JWT keeps the
 * stored one (they are never sent back to the browser). Refused while call
 * logging is on: its subscription belongs to the credentials that made it.
 * Saved credentials are checked at once.
 */
export async function savePhoneSystemCredentials(
  tenantId: string,
  userId: string,
  input: { clientId: unknown; clientSecret: unknown; jwt: unknown },
): Promise<PhoneSystemResult> {
  const t = await tenantRow(tenantId)
  if (!t) return { ok: false, error: 'not_found' }
  if (!t.has_phone_system) return { ok: false, error: 'off' }
  if (t.ringcentral_subscription_id) return { ok: false, error: 'logging_on' }
  const cid = cleanRcClientId(input.clientId)
  if (!cid.ok || !cid.value) return { ok: false, error: 'bad_client_id' }
  const secret = compactSecret(input.clientSecret)
  const jwt = compactSecret(input.jwt)
  if (jwt && !looksLikeJwt(jwt)) return { ok: false, error: 'bad_jwt' }
  if (secret.length > 200) return { ok: false, error: 'failed' }

  const { error } = await createAdminClient()
    .from('tenants')
    .update({ ringcentral_client_id: cid.value, ringcentral_identity: null, updated_at: new Date().toISOString() })
    .eq('id', tenantId)
  if (error) return { ok: false, error: 'failed' }
  if (secret) {
    const s = await setTenantSecret(tenantId, 'ringcentral_client_secret', secret)
    if (!s.ok) return { ok: false, error: 'failed' }
  }
  if (jwt) {
    const s = await setTenantSecret(tenantId, 'ringcentral_jwt', jwt)
    if (!s.ok) return { ok: false, error: 'failed' }
  }
  await logAudit({
    tenantId,
    userId,
    action: 'update',
    tableName: 'tenants',
    recordId: tenantId,
    changes: { via: 'ringcentral_credentials', client_id: cid.value, secret_changed: !!secret, jwt_changed: !!jwt },
  })
  return checkPhoneSystem(tenantId)
}

/** Forget the credentials (only with call logging off). */
export async function removePhoneSystemCredentials(tenantId: string, userId: string): Promise<PhoneSystemResult> {
  const t = await tenantRow(tenantId)
  if (!t) return { ok: false, error: 'not_found' }
  if (t.ringcentral_subscription_id) return { ok: false, error: 'logging_on' }
  const { error } = await createAdminClient()
    .from('tenants')
    .update({ ringcentral_client_id: null, ringcentral_identity: null, updated_at: new Date().toISOString() })
    .eq('id', tenantId)
  if (error) return { ok: false, error: 'failed' }
  const a = await setTenantSecret(tenantId, 'ringcentral_client_secret', null)
  const b = await setTenantSecret(tenantId, 'ringcentral_jwt', null)
  if (!a.ok || !b.ok) return { ok: false, error: 'failed' }
  await logAudit({ tenantId, userId, action: 'update', tableName: 'tenants', recordId: tenantId, changes: { via: 'ringcentral_credentials_removed' } })
  return { ok: true }
}

/**
 * Turn call logging on: our verification token goes to Vault FIRST (a
 * notification may come right after the subscription is made), then
 * RingCentral's subscription, then its id. Turning it on again replaces the
 * old subscription.
 */
export async function enableCallLogging(tenantId: string, userId: string): Promise<PhoneSystemResult> {
  const t = await tenantRow(tenantId)
  if (!t) return { ok: false, error: 'not_found' }
  if (!t.has_phone_system) return { ok: false, error: 'off' }
  const stored = await readTenantSecret(tenantId, 'ringcentral_webhook_token')
  if (!stored.ok) return { ok: false, error: 'not_read' }
  const token = stored.value && stored.value.length <= 32 ? stored.value : randomBytes(16).toString('hex')
  if (token !== stored.value) {
    const s = await setTenantSecret(tenantId, 'ringcentral_webhook_token', token)
    if (!s.ok) return { ok: false, error: 'failed' }
  }
  if (t.ringcentral_subscription_id) await rcDeleteSubscription(tenantId, t.ringcentral_subscription_id)
  const sub = await rcCreateCallSubscription(tenantId, rcWebhookUrl(tenantId), token)
  if (!sub.ok) {
    if (t.ringcentral_subscription_id) {
      await createAdminClient().from('tenants').update({ ringcentral_subscription_id: null, ringcentral_subscription_expires_at: null }).eq('id', tenantId)
    }
    return { ok: false, error: sub.error, detail: sub.detail }
  }
  const { error } = await createAdminClient()
    .from('tenants')
    .update({ ringcentral_subscription_id: sub.id, ringcentral_subscription_expires_at: sub.expiresAt })
    .eq('id', tenantId)
  if (error) {
    // Not recorded = not on: take it off RingCentral again.
    await rcDeleteSubscription(tenantId, sub.id)
    return { ok: false, error: 'failed' }
  }
  await logAudit({ tenantId, userId, action: 'update', tableName: 'tenants', recordId: tenantId, changes: { via: 'ringcentral_call_logging', on: true, expires_at: sub.expiresAt } })
  return { ok: true, expiresAt: sub.expiresAt }
}

/**
 * Turn call logging off. RingCentral's delete is best-effort; Sol's side is
 * cleared whatever it answers, and the token leaves Vault — a subscription
 * left over at RingCentral then only gets 401s.
 */
export async function disableCallLogging(tenantId: string, userId: string): Promise<PhoneSystemResult> {
  const t = await tenantRow(tenantId)
  if (!t) return { ok: false, error: 'not_found' }
  let remote: string = 'none'
  if (t.ringcentral_subscription_id) {
    const d = await rcDeleteSubscription(tenantId, t.ringcentral_subscription_id)
    remote = d.ok ? 'deleted' : d.error
  }
  const { error } = await createAdminClient()
    .from('tenants')
    .update({ ringcentral_subscription_id: null, ringcentral_subscription_expires_at: null })
    .eq('id', tenantId)
  if (error) return { ok: false, error: 'failed' }
  const s = await setTenantSecret(tenantId, 'ringcentral_webhook_token', null)
  if (!s.ok) return { ok: false, error: 'failed' }
  await logAudit({ tenantId, userId, action: 'update', tableName: 'tenants', recordId: tenantId, changes: { via: 'ringcentral_call_logging', on: false, remote } })
  return { ok: true }
}

/** The webhook's write. 'ignored' = the store has the phone system off. */
export async function recordRcEvent(tenantId: string, ev: RcCallEvent): Promise<'recorded' | 'ignored' | 'failed'> {
  const { data, error } = await createAdminClient().rpc('phone_call_rc_event', {
    p_tenant: tenantId,
    p_session: ev.session,
    p_direction: ev.direction,
    p_from: ev.from as string,
    p_to: ev.to as string,
    p_step: ev.step,
  })
  if (error) {
    console.error('[ringcentral] record', error.message)
    return 'failed'
  }
  return data ? 'recorded' : 'ignored'
}

export type CallerPawn = { id: string; ticket: string; principal: number; dueDate: string | null; overdue: boolean }
export type CallerLayaway = { id: string; number: string; balance: number }
/**
 * One customer the ringing number belongs to. `pawns` / `layaways`: that
 * customer's OPEN pawn tickets and ACTIVE layaways — undefined when the pop
 * may not show them (module off or no permission), null when the read failed
 * (never shown as "none").
 */
export type CallerMatch = {
  id: string
  name: string
  pawns?: CallerPawn[] | null
  layaways?: CallerLayaway[] | null
}

const OPEN_LOAN = ['active', 'extended', 'partial_paid'] as const
const OPEN_ROWS_MAX = 10

/** The store's live customers with this caller id (up to 3). null = could not be read. */
export async function matchCaller(
  tenantId: string,
  raw: string,
  show: { pawns: boolean; layaways: boolean; today: string },
): Promise<CallerMatch[] | null> {
  const key = callerKey(raw)
  if (!key) return []
  const admin = createAdminClient()
  const { data: ids, error } = await admin.rpc('voice_customers_by_phone', { p_tenant: tenantId, p_phone_key: key })
  if (error) return null
  const list = ((ids ?? []) as unknown as string[]).slice(0, 3)
  if (!list.length) return []
  const [cust, loans, lays] = await Promise.all([
    admin.from('customers').select('id, first_name, last_name').eq('tenant_id', tenantId).in('id', list),
    show.pawns
      ? admin
          .from('loans')
          .select('id, customer_id, ticket_number, principal, due_date')
          .eq('tenant_id', tenantId)
          .in('customer_id', list)
          .in('status', [...OPEN_LOAN])
          .is('deleted_at', null)
          .order('due_date', { ascending: true })
          .limit(OPEN_ROWS_MAX * list.length)
      : null,
    show.layaways
      ? admin
          .from('layaways')
          .select('id, customer_id, layaway_number, tracking_number, balance_remaining')
          .eq('tenant_id', tenantId)
          .in('customer_id', list)
          .eq('status', 'active')
          .is('deleted_at', null)
          .order('created_at', { ascending: true })
          .limit(OPEN_ROWS_MAX * list.length)
      : null,
  ])
  if (cust.error) return null
  if (loans?.error) console.error('[ringcentral] caller pawns', loans.error.message)
  if (lays?.error) console.error('[ringcentral] caller layaways', lays.error.message)
  return (cust.data ?? []).map((r) => {
    const m: CallerMatch = { id: r.id, name: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim() || raw }
    if (loans) {
      m.pawns = loans.error
        ? null
        : (loans.data ?? [])
            .filter((l) => l.customer_id === r.id)
            .slice(0, OPEN_ROWS_MAX)
            .map((l) => ({
              id: l.id,
              ticket: l.ticket_number ?? '—',
              principal: Number(l.principal),
              dueDate: l.due_date,
              overdue: !!l.due_date && l.due_date < show.today,
            }))
    }
    if (lays) {
      m.layaways = lays.error
        ? null
        : (lays.data ?? [])
            .filter((l) => l.customer_id === r.id)
            .slice(0, OPEN_ROWS_MAX)
            .map((l) => ({ id: l.id, number: l.layaway_number || l.tracking_number || '—', balance: Number(l.balance_remaining) }))
    }
    return m
  })
}
