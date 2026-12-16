import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getTenantSecret } from '@/lib/secrets/vault'
import {
  processStripeEvent,
  verifyStripeSignature,
  type StripeEventEnvelope,
} from '@/lib/stripe/webhook-events'

/**
 * One shop's OWN Stripe account (settings.stripe_charge_mode = 'own_key',
 * patches/0183). Sol Jewelry Suite created this endpoint on the shop's account when
 * its key was saved (setupOwnWebhook); the signing secret is that shop's
 * Vault secret 'stripe_webhook_secret' — so a valid signature proves the
 * event came from THIS shop's account, and the origin is the shop in the URL
 * and the account saved with its key (settings.stripe_own_account_id).
 *
 * Still accepted after the shop switches to another mode, so a payment
 * already open on its account is recorded when it completes. Handlers and
 * trust rules: src/lib/stripe/webhook-events.ts (the same as Connect).
 *
 * Fail closed: unknown shop, no secret or no account id → refused.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function POST(request: NextRequest, ctx: { params: Promise<{ tenantId: string }> }) {
  const { tenantId } = await ctx.params
  if (!UUID.test(tenantId)) return NextResponse.json({ error: 'not_found' }, { status: 404 })

  const raw = await request.text()
  const sig = request.headers.get('stripe-signature') ?? ''

  const [secret, { data: settings, error }] = await Promise.all([
    getTenantSecret(tenantId, 'stripe_webhook_secret'),
    createAdminClient()
      .from('settings')
      .select('stripe_own_account_id')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
  ])
  if (error) {
    console.error('[stripe-webhook/shop] settings read failed', error.message)
    return NextResponse.json({ error: 'handler_failed' }, { status: 500 })
  }
  const account = settings?.stripe_own_account_id ?? null
  if (!secret || !account) {
    console.warn('[stripe-webhook/shop] no own webhook configured for', tenantId)
    return NextResponse.json({ error: 'webhook_not_configured' }, { status: 503 })
  }
  if (!(await verifyStripeSignature(raw, sig, secret))) {
    return NextResponse.json({ error: 'invalid_signature' }, { status: 400 })
  }

  let event: StripeEventEnvelope
  try {
    event = JSON.parse(raw) as StripeEventEnvelope
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 })
  }
  // The endpoint listens to the shop's own account only. An event for one of
  // ITS connected accounts is not this shop's money.
  if (event.account) {
    console.warn('[stripe-webhook/shop] refused event for a connected account', event.account)
    return NextResponse.json({ received: true })
  }

  try {
    await processStripeEvent(event, { account, tenantId, connect: false })
    return NextResponse.json({ received: true })
  } catch (err) {
    console.error('[stripe-webhook/shop] handler error', err)
    return NextResponse.json({ error: 'handler_failed' }, { status: 500 })
  }
}
