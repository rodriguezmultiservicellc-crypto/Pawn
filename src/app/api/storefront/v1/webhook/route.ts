/**
 * PUT /api/storefront/v1/webhook — the website registers its own webhook
 * (patches/0260): `{ "url": "https://…" }` → 200 `{ url, secret, created }`.
 * The address follows the same rule as Settings (checkWebhookUrl, the DB
 * CHECK; else 400 bad_webhook_url). A NEW signing secret every call (a repeat
 * rotates it), shown only in this answer. After answering, Sol sends one
 * signed `ping.test` to the address — it never blocks or fails the answer.
 *
 * DELETE /api/storefront/v1/webhook — no more pings: 200 `{ url: null }`.
 * Both on the token's own site, write bucket.
 */

import { after } from 'next/server'
import { sfError, sfJson } from '@/lib/storefront/errors'
import { TEST_PING_TYPE } from '@/lib/storefront/events'
import { readJson, storefrontRoute } from '@/lib/storefront/route'
import { firstIssueField, storefrontWebhookSchema } from '@/lib/storefront/validation'
import { registerSiteWebhook, removeSiteWebhookFromSite, sendTestPing } from '@/lib/storefront/webhook-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const PUT = storefrontRoute('write', async (req, ctx) => {
  const raw = await readJson(req)
  if (raw === undefined) return sfError('invalid', ctx.requestId, { field: 'body' })
  const parsed = storefrontWebhookSchema.safeParse(raw)
  if (!parsed.success) return sfError('invalid', ctx.requestId, { field: firstIssueField(parsed.error) })
  const r = await registerSiteWebhook(ctx, parsed.data.url)
  if (r.status === 200) {
    const siteId = ctx.siteId
    after(async () => {
      try {
        await sendTestPing(siteId, TEST_PING_TYPE)
      } catch (err) {
        console.error('[storefront.webhook] test ping', ctx.requestId, err instanceof Error ? err.message : 'non-error thrown')
      }
    })
  }
  return sfJson(r.body, { requestId: ctx.requestId, status: r.status })
})

export const DELETE = storefrontRoute('write', async (_req, ctx) => {
  const r = await removeSiteWebhookFromSite(ctx)
  return sfJson(r.body, { requestId: ctx.requestId, status: r.status })
})
