import { NextResponse, type NextRequest } from 'next/server'
import { webhookSecretOrNull } from '@/lib/stripe/webhook-guard'
import {
  connectEventOrigin,
  processStripeEvent,
  verifyStripeSignature,
  type StripeEventEnvelope,
} from '@/lib/stripe/webhook-events'

/**
 * The platform's CONNECT webhook: events from every shop's Express account,
 * signed with STRIPE_WEBHOOK_SECRET, each carrying `event.account`. Register
 * it in the platform's Stripe Dashboard with "Listen to events on Connected
 * accounts". A shop on its OWN Stripe account (own_key) posts to
 * ./shop/[tenantId] instead. The handlers and every trust rule are in
 * src/lib/stripe/webhook-events.ts.
 *
 * Fail closed: with no signing secret configured every request is refused.
 */

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const raw = await request.text()
  const sig = request.headers.get('stripe-signature') ?? ''
  const secret = webhookSecretOrNull(process.env)
  if (!secret) {
    console.error('[stripe-webhook] STRIPE_WEBHOOK_SECRET is not set — refusing request')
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

  try {
    await processStripeEvent(event, await connectEventOrigin(event))
    return NextResponse.json({ received: true })
  } catch (err) {
    console.error('[stripe-webhook] handler error', err)
    return NextResponse.json({ error: 'handler_failed' }, { status: 500 })
  }
}
