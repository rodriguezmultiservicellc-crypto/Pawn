import 'server-only'

/**
 * Delivers due pings (patches/0254): claims up to DELIVER_BATCH (at most
 * PER_SITE of one site), POSTs each signed to its site's webhook (10 s, no
 * redirects, never to a private address) and records the answer. The run
 * itself — lanes per site, a site that does not answer, the deadline — is
 * deliverClaimed() in deliver.ts (tested).
 */

import { lookup } from 'node:dns/promises'
import { createAdminClient } from '@/lib/supabase/admin'
import { readTenantSecret } from '@/lib/secrets/vault'
import type { Database } from '@/types/database'
import { deliverClaimed, type ClaimedEvent, type DeliverSummary, type PostResult, type Target } from './deliver'
import { SIGNATURE_HEADER, isPrivateAddress, signatureHeader, storefrontSecretKind } from './signing'

export const DELIVER_BATCH = 50
const PER_SITE = 5
const CONCURRENCY = 10
const TIMEOUT_MS = 10_000
/** Nothing new starts after this much of the run (the route's maxDuration is 60 s). */
const RUN_BUDGET_MS = 40_000

type ClaimArgs = Database['public']['Functions']['storefront_events_claim']['Args']
type DoneRpcArgs = Database['public']['Functions']['storefront_event_done']['Args']

/**
 * Every address the webhook's name points at must be public — a name can be
 * made to point at a private network or a cloud metadata address. Checked
 * before each request (fetch resolves the name again; this stops the plain
 * case, the address rules of checkWebhookUrl stop typed IPs).
 */
async function publicHost(url: string): Promise<boolean> {
  try {
    const host = new URL(url).hostname
    const found = await lookup(host, { all: true, verbatim: true })
    return found.length > 0 && found.every((a) => !isPrivateAddress(a.address))
  } catch {
    return false
  }
}

/** One signed POST. Used by the cron and by Settings' "Send a test". */
export async function postSigned(url: string, secret: string, body: string): Promise<PostResult> {
  if (!(await publicHost(url))) return { ok: false, status: null, error: 'address_refused' }
  try {
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'SolStorefront/1',
        [SIGNATURE_HEADER]: signatureHeader(secret, body, Math.floor(Date.now() / 1000)),
      },
      body,
    })
    // The answer's body is never read: free the connection.
    await res.body?.cancel().catch(() => {})
    const ok = res.status >= 200 && res.status < 300
    return { ok, status: res.status, error: ok ? null : `http_${res.status}` }
  } catch (err) {
    const name = err instanceof Error ? err.name : ''
    return { ok: false, status: null, error: name === 'TimeoutError' ? 'timeout' : 'no_answer' }
  }
}

/** Where a site's pings go: its live webhook and its secret. Throws when it could not be read (rule 53). */
export async function webhookTarget(siteId: string): Promise<Target> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('tenant_id, webhook_url, deleted_at')
    .eq('id', siteId)
    .maybeSingle()
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  if (!data || data.deleted_at || !data.webhook_url) return { kind: 'gone' }
  const secret = await readTenantSecret(data.tenant_id, storefrontSecretKind(siteId))
  if (!secret.ok) throw new Error('vault: secret not read')
  return secret.value ? { kind: 'ok', url: data.webhook_url, secret: secret.value } : { kind: 'no_secret' }
}

export async function deliverDueEvents(): Promise<DeliverSummary> {
  const started = Date.now()
  const admin = createAdminClient()
  const claimArgs: ClaimArgs = { p_limit: DELIVER_BATCH, p_per_site: PER_SITE }
  const { data, error } = await admin.rpc('storefront_events_claim', claimArgs)
  if (error) throw new Error(`storefront_events_claim: ${error.message}`)
  const events: ClaimedEvent[] = (data ?? []).map((e) => ({
    id: e.id,
    type: e.type,
    created_at: e.created_at,
    data: e.data,
    site_id: e.site_id,
    tenant_id: e.tenant_id,
    attempts: e.attempts,
  }))
  if (events.length === 0) return { claimed: 0, delivered: 0, retrying: 0, dropped: 0, skipped: 0 }

  return deliverClaimed(
    events,
    {
      target: webhookTarget,
      post: postSigned,
      nowMs: () => Date.now(),
      done: async (a) => {
        // p_status / p_error are NULL-able in SQL; the generated Args do not say so.
        const args = {
          p_id: a.id,
          p_ok: a.ok,
          p_status: a.status,
          p_error: a.error,
          p_retry_seconds: a.retrySeconds,
          p_give_up: a.giveUp,
        } as DoneRpcArgs
        const { error: e } = await admin.rpc('storefront_event_done', args)
        if (e) throw new Error(e.message)
      },
    },
    { concurrency: CONCURRENCY, deadlineMs: started + RUN_BUDGET_MS },
  )
}
