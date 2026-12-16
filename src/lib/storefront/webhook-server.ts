import 'server-only'

/**
 * A website's webhook (patches/0254, 0260): the ONE place that saves or clears
 * the address, makes the signing secret and sends a test. Two doors use it:
 * Settings → Online store → Websites (the owner, `setBy: 'owner'`) and
 * PUT / DELETE /api/storefront/v1/webhook (the website itself, `setBy:
 * 'site'`). The callers check who may act and write the audit row; this file
 * never logs or returns a secret except the one it just made.
 */

import { randomUUID } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { readTenantSecret, setTenantSecret } from '@/lib/secrets/vault'
import { postSigned, webhookTarget } from './deliver-server'
import { SITE_DELETED_TYPE } from './events'
import { logAudit } from '@/lib/audit'
import { STOREFRONT_ERRORS, errorBody } from './errors'
import {
  checkWebhookUrl,
  eventEnvelope,
  newWebhookSecret,
  storefrontSecretKind,
  webhookUrlForAudit,
  type WebhookEnv,
} from './signing'

export type WebhookSetBy = 'owner' | 'site'

/** The running deployment's view of "Sol itself" for checkWebhookUrl. */
export function webhookEnv(): WebhookEnv {
  return {
    appUrl: process.env.NEXT_PUBLIC_APP_URL,
    baseDomain: process.env.NEXT_PUBLIC_BASE_DOMAIN,
    vercelHosts: [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL],
  }
}

/** checkWebhookUrl with this deployment's env (the same rule as the DB CHECK). */
export function checkWebhookUrlHere(raw: unknown): string | null {
  return checkWebhookUrl(typeof raw === 'string' ? raw : '', webhookEnv())
}

type SiteWebhookRow = { id: string; webhook_url: string | null; webhook_secret_set_at: string | null }

async function liveSite(tenantId: string, siteId: string): Promise<SiteWebhookRow | null> {
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .select('id, webhook_url, webhook_secret_set_at')
    .eq('id', siteId)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .maybeSingle()
  if (error) throw new Error(`storefront_sites: ${error.message}`)
  return data
}

export type WebhookFail = { ok: false; error: 'not_found' | 'generic' | 'no_webhook' }

/**
 * Save the (already checked) address on a live site of this shop.
 * `secret: 'if_none'` (Settings) makes a secret only the first time;
 * `'always'` (the website registering) makes a new one every time. The new
 * secret goes to Vault BEFORE the row: the address is never live with a
 * secret nobody has. Returns that secret (once) and the address before.
 */
export async function saveSiteWebhook(args: {
  tenantId: string
  siteId: string
  url: string
  setBy: WebhookSetBy
  secret: 'if_none' | 'always'
}): Promise<{ ok: true; secret: string | null; previous: string | null } | WebhookFail> {
  const site = await liveSite(args.tenantId, args.siteId)
  if (!site) return { ok: false, error: 'not_found' }
  let secret: string | null = null
  if (args.secret === 'always' || !site.webhook_secret_set_at) {
    secret = newWebhookSecret()
    const saved = await setTenantSecret(args.tenantId, storefrontSecretKind(site.id), secret)
    if (!saved.ok) {
      console.error('[storefront.webhook] secret', saved.error)
      return { ok: false, error: 'generic' }
    }
  }
  const { data, error } = await createAdminClient()
    .from('storefront_sites')
    .update({
      webhook_url: args.url,
      webhook_set_by: args.setBy,
      ...(secret ? { webhook_secret_set_at: new Date().toISOString() } : {}),
    })
    .eq('id', site.id)
    .eq('tenant_id', args.tenantId)
    .is('deleted_at', null)
    .select('id')
    .maybeSingle()
  if (error) {
    console.error('[storefront.webhook] save', error.message)
    return { ok: false, error: 'generic' }
  }
  if (!data) return { ok: false, error: 'not_found' }
  return { ok: true, secret, previous: site.webhook_url }
}

/** A new signing secret for a site that has an address; the old one stops working at once. */
export async function rotateSiteWebhookSecret(
  tenantId: string,
  siteId: string,
): Promise<{ ok: true; secret: string } | WebhookFail> {
  const site = await liveSite(tenantId, siteId)
  if (!site) return { ok: false, error: 'not_found' }
  if (!site.webhook_url) return { ok: false, error: 'no_webhook' }
  const secret = newWebhookSecret()
  const saved = await setTenantSecret(tenantId, storefrontSecretKind(site.id), secret)
  if (!saved.ok) {
    console.error('[storefront.webhook] secret', saved.error)
    return { ok: false, error: 'generic' }
  }
  const { error } = await createAdminClient()
    .from('storefront_sites')
    .update({ webhook_secret_set_at: new Date().toISOString() })
    .eq('id', site.id)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
  // The secret is already the new one: only the date on the page is behind.
  if (error) console.error('[storefront.webhook] secret date', error.message)
  return { ok: true, secret }
}

/** No more pings: the address and the secret go (waiting pings are given up by the cron). */
export async function clearSiteWebhook(
  tenantId: string,
  siteId: string,
): Promise<{ ok: true; previous: string | null } | WebhookFail> {
  const site = await liveSite(tenantId, siteId)
  if (!site) return { ok: false, error: 'not_found' }
  const { error } = await createAdminClient()
    .from('storefront_sites')
    .update({ webhook_url: null, webhook_secret_set_at: null, webhook_set_by: null })
    .eq('id', site.id)
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
  if (error) {
    console.error('[storefront.webhook] remove', error.message)
    return { ok: false, error: 'generic' }
  }
  const cleared = await setTenantSecret(tenantId, storefrontSecretKind(site.id), null)
  if (!cleared.ok) console.error('[storefront.webhook] remove: secret', cleared.error)
  return { ok: true, previous: site.webhook_url }
}

/**
 * One signed ping now, through postSigned (the cron's own path: the address is
 * checked when the connection is made). Not an outbox row: nothing is retried.
 * Settings sends `shop.changed` (harmless: "read the shop again"); the
 * website's own registration sends `ping.test`.
 */
export async function sendTestPing(
  siteId: string,
  type: 'shop.changed' | 'ping.test',
): Promise<
  { ok: true; status: number | null; refused: boolean } | { ok: false; error: 'no_webhook' | 'generic' | 'site_suspended' }
> {
  let target: Awaited<ReturnType<typeof webhookTarget>>
  try {
    target = await webhookTarget(siteId)
  } catch (err) {
    console.error('[storefront.webhook] test', err instanceof Error ? err.message : err)
    return { ok: false, error: 'generic' }
  }
  if (target.kind === 'gone') return { ok: false, error: 'no_webhook' }
  if (target.kind === 'no_secret') return { ok: false, error: 'generic' }
  if (target.kind === 'suspended') return { ok: false, error: 'site_suspended' }
  const body = JSON.stringify(eventEnvelope({ id: randomUUID(), type, created_at: new Date().toISOString(), data: {} }))
  const r = await postSigned(target.url, target.secret, body)
  return { ok: true, status: r.status, refused: r.error === 'address_refused' }
}

/**
 * T-5: the ONE signed `site.deleted` ping, sent by deleteSiteAction right
 * AFTER the website is soft-deleted and BEFORE its secret is cleared
 * (webhookTarget answers "gone" for a deleted site, so this reads the row
 * itself). Only a website that was approved and has a webhook gets it; a
 * billing-suspended one too (the delete is final either way). Never throws:
 * a lost ping is caught by the 410 site_deleted on the website's next call.
 */
export async function sendSiteDeletedPing(tenantId: string, siteId: string): Promise<void> {
  try {
    const { data, error } = await createAdminClient()
      .from('storefront_sites')
      .select('webhook_url, approval, deleted_at')
      .eq('id', siteId)
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (error) throw new Error(`storefront_sites: ${error.message}`)
    if (!data?.deleted_at || !data.webhook_url || data.approval !== 'approved') return
    const secret = await readTenantSecret(tenantId, storefrontSecretKind(siteId))
    if (!secret.ok || !secret.value) return
    const body = JSON.stringify(
      eventEnvelope({ id: randomUUID(), type: SITE_DELETED_TYPE, created_at: new Date().toISOString(), data: {} }),
    )
    await postSigned(data.webhook_url, secret.value, body)
  } catch (err) {
    console.error('[storefront.webhook] site.deleted', err instanceof Error ? err.message : err)
  }
}

// ---------------------------------------------------------------------------
// The website's own door (PUT / DELETE /api/storefront/v1/webhook, patches/0260;
// Eddy, 2026-12-16: "the system should be able to connect everything itself").
// The site is ALWAYS the token's; the audit row says `by: 'site'` and the
// token, never the secret.

type SiteCaller = { tenantId: string; siteId: string; tokenId: string }
export type WebhookApiResult = { status: number; body: unknown }

/**
 * Registers the address and answers a NEW signing secret every time (a repeat
 * call rotates it). `created` = this address was not the one on file. The
 * caller sends the test ping AFTER answering (it never blocks or fails this).
 */
export async function registerSiteWebhook(caller: SiteCaller, rawUrl: unknown): Promise<WebhookApiResult> {
  const url = checkWebhookUrlHere(rawUrl)
  if (!url) return { status: STOREFRONT_ERRORS.bad_webhook_url, body: errorBody('bad_webhook_url', { field: 'url' }) }
  const r = await saveSiteWebhook({ tenantId: caller.tenantId, siteId: caller.siteId, url, setBy: 'site', secret: 'always' })
  if (!r.ok) {
    if (r.error === 'not_found') return { status: STOREFRONT_ERRORS.unauthorized, body: errorBody('unauthorized') }
    throw new Error('storefront webhook: not saved')
  }
  if (!r.secret) throw new Error('storefront webhook: no secret made')
  await logAudit({
    tenantId: caller.tenantId,
    userId: null,
    action: 'storefront_webhook_registered',
    tableName: 'storefront_sites',
    recordId: caller.siteId,
    changes: {
      by: 'site',
      token_id: caller.tokenId,
      webhook_url: webhookUrlForAudit(url),
      previous: webhookUrlForAudit(r.previous),
      new_secret: true,
    },
  })
  return { status: 200, body: { url, secret: r.secret, created: r.previous !== url } }
}

/** Clears the address and the secret (Settings' "Stop sending updates"). Safe to call twice. */
export async function removeSiteWebhookFromSite(caller: SiteCaller): Promise<WebhookApiResult> {
  const r = await clearSiteWebhook(caller.tenantId, caller.siteId)
  if (!r.ok) {
    if (r.error === 'not_found') return { status: STOREFRONT_ERRORS.unauthorized, body: errorBody('unauthorized') }
    throw new Error('storefront webhook: not cleared')
  }
  if (r.previous) {
    await logAudit({
      tenantId: caller.tenantId,
      userId: null,
      action: 'storefront_webhook_registered',
      tableName: 'storefront_sites',
      recordId: caller.siteId,
      changes: { by: 'site', token_id: caller.tokenId, webhook_url: null, previous: webhookUrlForAudit(r.previous) },
    })
  }
  return { status: 200, body: { url: null } }
}
