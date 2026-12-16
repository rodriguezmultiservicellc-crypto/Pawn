import 'server-only'

/**
 * Delivers due pings (patches/0254-0255): claims up to DELIVER_BATCH (at most
 * PER_SITE of one site), POSTs each signed to its site's webhook
 * (`postSigned`, safe-post.ts: 10 s, no redirects, every address checked when
 * the connection is made) and records the answer. A site that answers 2xx
 * keeps draining DRAIN_BATCH at a time while the run has time. The run itself
 * — lanes per site, the drain, a site that does not answer, the deadline — is
 * deliverClaimed() in deliver.ts (tested).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { readTenantSecret } from '@/lib/secrets/vault'
import type { Database } from '@/types/database'
import { deliverClaimed, type ClaimedEvent, type DeliverSummary, type Target } from './deliver'
import { postSignedWith, type PostResult } from './safe-post'
import { storefrontSecretKind } from './signing'

export const DELIVER_BATCH = 50
const PER_SITE = 5
const DRAIN_BATCH = 20
const CONCURRENCY = 10
/** Nothing new starts after this much of the run (the route's maxDuration is 60 s). */
const RUN_BUDGET_MS = 40_000

type ClaimArgs = Database['public']['Functions']['storefront_events_claim']['Args']
type ClaimSiteArgs = Database['public']['Functions']['storefront_events_claim_site']['Args']
type DoneRpcArgs = Database['public']['Functions']['storefront_event_done']['Args']
type EventRowDb = Database['public']['Tables']['storefront_events']['Row']

/** One signed POST to a webhook. Used by the cron and by Settings' "Send a test". */
export function postSigned(url: string, secret: string, body: string): Promise<PostResult> {
  return postSignedWith(url, secret, body)
}

/** Where a site's pings go: its live webhook and its secret (none while the site is suspended). Throws when it could not be read (rule 53). */
export async function webhookTarget(siteId: string): Promise<Target> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('tenant_id, webhook_url, deleted_at, billing_suspended_at, approval')
    .eq('id', siteId)
    .maybeSingle()
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  // A website Sol has not approved (patches/0265) is not live: nothing is posted to it.
  if (!data || data.deleted_at || !data.webhook_url || data.approval !== 'approved') return { kind: 'gone' }
  // Suspended for billing (rule 70): never POSTed; its pings wait (newer
  // changes fold into them) and go out once the suspension is lifted.
  if (data.billing_suspended_at) return { kind: 'suspended' }
  const secret = await readTenantSecret(data.tenant_id, storefrontSecretKind(siteId))
  if (!secret.ok) throw new Error('vault: secret not read')
  return secret.value ? { kind: 'ok', url: data.webhook_url, secret: secret.value } : { kind: 'no_secret' }
}

function toClaimed(rows: EventRowDb[] | null): ClaimedEvent[] {
  return (rows ?? []).map((e) => ({
    id: e.id,
    type: e.type,
    created_at: e.created_at,
    data: e.data,
    site_id: e.site_id,
    tenant_id: e.tenant_id,
    attempts: e.attempts,
  }))
}

export async function deliverDueEvents(): Promise<DeliverSummary> {
  const started = Date.now()
  const admin = createAdminClient()
  const claimArgs: ClaimArgs = { p_limit: DELIVER_BATCH, p_per_site: PER_SITE }
  const { data, error } = await admin.rpc('storefront_events_claim', claimArgs)
  if (error) throw new Error(`storefront_events_claim: ${error.message}`)
  const events = toClaimed(data)
  if (events.length === 0) return { claimed: 0, delivered: 0, retrying: 0, dropped: 0, skipped: 0 }

  return deliverClaimed(
    events,
    {
      target: webhookTarget,
      post: postSigned,
      nowMs: () => Date.now(),
      claimMore: async (siteId) => {
        const args: ClaimSiteArgs = { p_site_id: siteId, p_limit: DRAIN_BATCH }
        const { data: more, error: e } = await admin.rpc('storefront_events_claim_site', args)
        if (e) throw new Error(`storefront_events_claim_site: ${e.message}`)
        return toClaimed(more)
      },
      done: async (a) => {
        // p_status / p_error are NULL-able in SQL; the generated Args do not say so.
        const args = {
          p_id: a.id,
          p_ok: a.ok,
          p_status: a.status,
          p_error: a.error,
          p_retry_seconds: a.retrySeconds,
          p_give_up: a.giveUp,
          p_tried: a.tried,
        } as DoneRpcArgs
        const { error: e } = await admin.rpc('storefront_event_done', args)
        if (e) throw new Error(e.message)
      },
    },
    { concurrency: CONCURRENCY, deadlineMs: started + RUN_BUDGET_MS },
  )
}
