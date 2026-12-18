import { NextResponse, type NextRequest } from 'next/server'
import { verifyWebhookSignature } from '@/lib/stripe/saas'
import {
  handleInvoicePaid,
  handleInvoicePaymentFailed,
  handleSubscriptionDeleted,
  handleSubscriptionUpsert,
  handleTrialWillEnd,
  type StripeEvent,
  type StripeInvoice,
  type StripeSubscription,
} from '@/lib/saas/webhook-handlers'
import { TEXT_CREDIT_KIND, bookTopupSession } from '@/lib/campaigns/credit-server'

/**
 * POST /api/stripe/saas/webhook
 *
 * Receives Stripe events for the SaaS-billing surface (RMS platform
 * account). NOT the per-tenant Connect webhook — that one lives at
 * /api/stripe/webhook for loan-payoff + layaway flows.
 *
 * Signing:
 *   Stripe signs the body with STRIPE_SAAS_WEBHOOK_SECRET. The signing
 *   secret is endpoint-specific — distinct from STRIPE_WEBHOOK_SECRET
 *   used by the Connect webhook. With no secret configured the endpoint
 *   refuses EVERY request (503), in any environment.
 *
 * Idempotency:
 *   Stripe retries on non-2xx for up to 3 days. Our handlers are upserts
 *   keyed on stable IDs (tenant_id for subscriptions, stripe_invoice_id
 *   for invoices), so re-processing is safe.
 *
 * Event types handled:
 *   customer.subscription.created
 *   customer.subscription.updated
 *   customer.subscription.deleted
 *   customer.subscription.trial_will_end
 *   invoice.paid
 *   invoice.payment_failed
 *
 *   checkout.session.completed / async_payment_succeeded: a text-credit
 *   purchase (metadata.sol_kind = 'text_credit', patches/0310) is booked;
 *   a subscription checkout is a no-op — subscription.created carries the
 *   full state.
 *
 * Runtime: Node — Web Crypto for HMAC verification works in Edge too,
 * but we read the body via req.text() which is fine in Node.
 */
export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_SAAS_WEBHOOK_SECRET ?? ''
  const sigHeader = req.headers.get('stripe-signature')
  const payload = await req.text()

  // Fail closed, as the Connect webhook does (src/app/api/stripe/webhook):
  // with no signing secret every request is refused — there is no unsigned
  // mode, in any environment. An unsigned event could put any shop on any
  // plan.
  if (!secret) {
    console.error(
      '[saas-webhook] STRIPE_SAAS_WEBHOOK_SECRET is not set — refusing request',
    )
    return NextResponse.json(
      { error: 'webhook_not_configured' },
      { status: 503 },
    )
  }
  const verify = await verifyWebhookSignature({
    payload,
    signatureHeader: sigHeader,
    secret,
  })
  if (!verify.ok) {
    console.error('[saas-webhook] signature_invalid', verify.reason)
    return NextResponse.json(
      { error: `signature_invalid:${verify.reason}` },
      { status: 400 },
    )
  }

  let event: StripeEvent
  try {
    event = JSON.parse(payload) as StripeEvent
  } catch {
    return NextResponse.json({ error: 'bad_json' }, { status: 400 })
  }

  try {
    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const sub = event.data.object as StripeSubscription
        const result = await handleSubscriptionUpsert(sub, {
          created: event.type === 'customer.subscription.created',
        })
        return NextResponse.json({
          received: true,
          handled: result.ok,
          tenant_id: result.tenantId,
          reason: result.reason,
        })
      }
      case 'customer.subscription.deleted': {
        const sub = event.data.object as StripeSubscription
        const result = await handleSubscriptionDeleted(sub)
        return NextResponse.json({
          received: true,
          handled: result.ok,
          tenant_id: result.tenantId,
          reason: result.reason,
        })
      }
      case 'customer.subscription.trial_will_end': {
        const sub = event.data.object as StripeSubscription
        const result = await handleTrialWillEnd(sub)
        return NextResponse.json({
          received: true,
          handled: result.ok,
          tenant_id: result.tenantId,
        })
      }
      case 'invoice.paid': {
        const invoice = event.data.object as StripeInvoice
        const result = await handleInvoicePaid(invoice)
        return NextResponse.json({
          received: true,
          handled: result.ok,
          tenant_id: result.tenantId,
          reason: result.reason,
        })
      }
      case 'invoice.payment_failed': {
        const invoice = event.data.object as StripeInvoice
        const result = await handleInvoicePaymentFailed(invoice)
        return NextResponse.json({
          received: true,
          handled: result.ok,
          tenant_id: result.tenantId,
          reason: result.reason,
        })
      }
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        // Text credit bought on Settings → Text credit (patches/0310): booked
        // here AND by the success page; text_credit_topup books a session once.
        // The session is read again from Stripe — never trusted from the event.
        const session = event.data.object as { id?: string; metadata?: Record<string, string> | null }
        if (session.metadata?.sol_kind === TEXT_CREDIT_KIND && session.id) {
          const r = await bookTopupSession(session.id, null)
          // Not paid yet (async methods) = wait for async_payment_succeeded; a read failure = 500 so Stripe retries.
          if (!r.ok && r.error === 'failed') return NextResponse.json({ error: 'text_credit_not_booked' }, { status: 500 })
          return NextResponse.json({ received: true, handled: r.ok, reason: r.ok ? undefined : r.error })
        }
        // A subscription checkout: subscription.created carries the full state.
        return NextResponse.json({ received: true, handled: false, skipped: true })
      }
      default:
        return NextResponse.json({ received: true, ignored: true })
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'unknown'
    console.error('[saas-webhook] handler_error', event.type, msg)
    // Return 500 so Stripe retries — only if the failure is transient.
    // Most of our handlers return non-throw errors via { ok: false }.
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
