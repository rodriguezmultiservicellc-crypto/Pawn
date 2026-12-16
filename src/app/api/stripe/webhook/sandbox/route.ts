import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { sandboxStripeAccountId, sandboxStripeKey } from '@/lib/stripe/online'
import {
  processStripeEvent,
  verifyStripeSignature,
  type StripeEventEnvelope,
} from '@/lib/stripe/webhook-events'

/**
 * The Storefront API SANDBOX's Stripe webhook (patches/0267): Sol's own Stripe
 * account in TEST mode, endpoint made by hand on the Stripe dashboard (test
 * mode) with the events checkout.session.completed, checkout.session.expired,
 * payment_intent.succeeded. Its signing secret is STRIPE_WEBHOOK_SECRET_TEST.
 *
 * Live and test can never cross:
 * - only a TEST event (`livemode: false`) signed with the TEST secret is read;
 * - its origin is ALWAYS the demo shop (storefront_sandbox_tenant()) and the
 *   test account — so the trust rules in webhook-events.ts (our row, the same
 *   shop, the same account, the exact amount) settle demo-shop orders only;
 * - the demo shop never has a live key (onlineStripe decides by the shop), and
 *   the live receivers never know the test secret.
 *
 * Fail closed: no secret, no test key, no demo shop → refused.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const secret = (process.env.STRIPE_WEBHOOK_SECRET_TEST ?? '').trim()
  const apiKey = sandboxStripeKey()
  if (!secret || !apiKey) {
    console.warn('[stripe-webhook/sandbox] not configured (STRIPE_WEBHOOK_SECRET_TEST / STRIPE_SECRET_KEY_TEST)')
    return NextResponse.json({ error: 'webhook_not_configured' }, { status: 503 })
  }
  const raw = await request.text()
  const sig = request.headers.get('stripe-signature') ?? ''
  if (!(await verifyStripeSignature(raw, sig, secret))) {
    return NextResponse.json({ error: 'invalid_signature' }, { status: 400 })
  }

  let event: StripeEventEnvelope & { livemode?: boolean }
  try {
    event = JSON.parse(raw) as StripeEventEnvelope & { livemode?: boolean }
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 })
  }
  if (event.livemode !== false) {
    console.warn('[stripe-webhook/sandbox] refused a live-mode event', event.id)
    return NextResponse.json({ received: true })
  }
  if (event.account) {
    console.warn('[stripe-webhook/sandbox] refused event for a connected account', event.account)
    return NextResponse.json({ received: true })
  }

  try {
    const { data: tenantId, error } = await createAdminClient().rpc('storefront_sandbox_tenant')
    if (error) throw new Error(`storefront_sandbox_tenant: ${error.message}`)
    if (!tenantId) {
      console.warn('[stripe-webhook/sandbox] no demo shop')
      return NextResponse.json({ error: 'webhook_not_configured' }, { status: 503 })
    }
    const account = await sandboxStripeAccountId(apiKey)
    await processStripeEvent(event, { account, tenantId, connect: false })
    return NextResponse.json({ received: true })
  } catch (err) {
    console.error('[stripe-webhook/sandbox] handler error', err)
    return NextResponse.json({ error: 'handler_failed' }, { status: 500 })
  }
}
