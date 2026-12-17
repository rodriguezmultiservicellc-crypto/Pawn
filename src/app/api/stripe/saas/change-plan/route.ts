import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { updateSubscriptionPrice } from '@/lib/stripe/saas'
import { logAudit } from '@/lib/audit'
import { planPrice } from '@/lib/saas/founding'
import { PlanItemError } from '@/lib/saas/plan-item'
import { AddonNotReadyError } from '@/lib/saas/addons'

/**
 * POST /api/stripe/saas/change-plan
 *
 * Body (JSON):
 *   { tenant_id: string, plan_code: string,
 *     cycle: 'monthly' | 'yearly' }
 *
 * Auth:
 *   Owner / chain_admin at the target tenant, OR superadmin.
 *
 * Returns:
 *   { ok: true, subscription_id: string } — the local DB will be
 *   reconciled by the customer.subscription.updated webhook event
 *   that Stripe fires after this call. The UI shows a "your plan
 *   will update once Stripe confirms" banner via ?changed=1.
 *
 * vs /api/stripe/saas/checkout: that endpoint creates a brand-new
 * subscription via hosted Checkout. This endpoint mutates an existing
 * subscription's price — proration handled by Stripe.
 */
export async function POST(req: NextRequest) {
  const ctx = await getCtx()
  if (!ctx) {
    return NextResponse.json({ error: 'unauthenticated' }, { status: 401 })
  }

  let body: { tenant_id?: string; plan_code?: string; cycle?: string }
  try {
    body = (await req.json()) as typeof body
  } catch {
    return NextResponse.json({ error: 'bad_json' }, { status: 400 })
  }

  const tenantId = (body.tenant_id ?? '').trim()
  const planCode = (body.plan_code ?? '').trim()
  const cycle = body.cycle === 'yearly' ? 'yearly' : 'monthly'

  if (!tenantId || !planCode) {
    return NextResponse.json(
      { error: 'tenant_id_and_plan_code_required' },
      { status: 400 },
    )
  }

  // Auth: superadmin OR owner/chain_admin.
  if (ctx.globalRole !== 'superadmin') {
    const { data: ut } = await ctx.supabase
      .from('user_tenants')
      .select('role')
      .eq('user_id', ctx.userId)
      .eq('tenant_id', tenantId)
      .eq('is_active', true)
      .maybeSingle()

    let ok = ut?.role === 'owner' || ut?.role === 'chain_admin'
    if (!ok) {
      const { data: tenant } = await ctx.supabase
        .from('tenants')
        .select('parent_tenant_id')
        .eq('id', tenantId)
        .maybeSingle()
      if (tenant?.parent_tenant_id) {
        const { data: chainAdmin } = await ctx.supabase
          .from('user_tenants')
          .select('role')
          .eq('user_id', ctx.userId)
          .eq('tenant_id', tenant.parent_tenant_id)
          .eq('role', 'chain_admin')
          .eq('is_active', true)
          .maybeSingle()
        ok = !!chainAdmin
      }
    }
    if (!ok) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 })
    }
  }

  const admin = createAdminClient()

  const [planRes, subRes] = await Promise.all([
    admin
      .from('subscription_plans')
      .select(
        'id, code, name, price_monthly_cents, price_yearly_cents, stripe_price_monthly_id, stripe_price_yearly_id, founding_price_monthly_cents, founding_price_yearly_cents, stripe_founding_price_monthly_id, stripe_founding_price_yearly_id, is_active',
      )
      .eq('code', planCode)
      .maybeSingle(),
    admin
      .from('tenant_subscriptions')
      .select('plan_id, status, billing_cycle, stripe_subscription_id, founding_price')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
  ])

  if (planRes.error || !planRes.data) {
    return NextResponse.json({ error: 'plan_not_found' }, { status: 404 })
  }
  if (!planRes.data.is_active) {
    return NextResponse.json({ error: 'plan_inactive' }, { status: 400 })
  }

  const sub = subRes.data
  if (!sub?.stripe_subscription_id) {
    return NextResponse.json(
      { error: 'no_active_subscription_use_checkout' },
      { status: 409 },
    )
  }

  // A founding store moves to the new plan's founding price (patches/0286).
  const { data: foundingRow, error: foundingErr } = await admin
    .from('tenants')
    .select('founding_store')
    .eq('id', tenantId)
    .maybeSingle()
  if (foundingErr) {
    console.error('[saas.change-plan] founding read failed', foundingErr.message)
    return NextResponse.json({ error: 'tenant_read_failed' }, { status: 500 })
  }
  const newPrice = planPrice(planRes.data, cycle, !!foundingRow?.founding_store)
  const newPriceId = newPrice.priceId

  // Idempotency: same plan + cycle + founding-or-not = no-op. A store marked
  // founding after it subscribed moves to the founding price here.
  if (
    sub.plan_id === planRes.data.id &&
    sub.billing_cycle === cycle &&
    sub.founding_price === newPrice.founding
  ) {
    return NextResponse.json({
      ok: true,
      subscription_id: sub.stripe_subscription_id,
      no_op: true,
    })
  }

  if (!newPriceId) {
    return NextResponse.json(
      { error: 'plan_not_synced_to_stripe' },
      { status: 409 },
    )
  }

  // Sol's plan products: how the plan item is told from add-on items when
  // its price predates the sol_kind marker (planItemOf).
  const { data: planProducts, error: productsErr } = await admin
    .from('subscription_plans')
    .select('stripe_product_id')
  if (productsErr) {
    console.error('[saas.change-plan] plan products', tenantId, productsErr.message)
    return NextResponse.json({ error: 'stripe_update_failed' }, { status: 500 })
  }
  // Websites add-on prices: the add-on items follow a change of interval in
  // the same request (Stripe refuses mixed monthly / yearly items).
  const { data: addonPrices, error: addonErr } = await admin
    .from('billing_addon_prices')
    .select('code, amount_monthly, stripe_price_monthly_id, stripe_price_yearly_id')
  if (addonErr) {
    console.error('[saas.change-plan] add-on prices', tenantId, addonErr.message)
    return NextResponse.json({ error: 'stripe_update_failed' }, { status: 500 })
  }

  let updated
  try {
    updated = await updateSubscriptionPrice({
      subscriptionId: sub.stripe_subscription_id,
      newPriceId,
      planProductIds: (planProducts ?? []).map((p) => p.stripe_product_id),
      prorationBehavior: 'create_prorations',
      metadata: {
        tenant_id: tenantId,
        plan_code: planRes.data.code,
        cycle,
      },
      addons: { prices: addonPrices ?? [], interval: cycle === 'yearly' ? 'year' : 'month' },
      // One key per request. A key made of (tenant, plan, cycle, sub) alone
      // made Stripe REPLAY the first answer when a shop went basic → pro →
      // basic → pro within 24 hours: the last change silently did nothing. A
      // double-click is harmless without it: the second request sets the price
      // the item already has, which changes and bills nothing.
      idempotencyKey: `pawn_change_${tenantId}_${randomUUID()}`,
    })
  } catch (err) {
    if (err instanceof AddonNotReadyError) {
      // A website add-on has no Stripe Price for the new interval: nothing was written.
      console.error('[saas.change-plan] add-on not ready', tenantId, err.codes)
      return NextResponse.json({ error: 'addon_not_ready' }, { status: 409 })
    }
    if (err instanceof PlanItemError) {
      // No plan item (or two) on the subscription: nothing was written.
      console.error('[saas.change-plan] plan item', tenantId, err.code, err.itemIds)
      return NextResponse.json({ error: err.code }, { status: 409 })
    }
    // Stripe's own words stay in the server log.
    console.error('[saas.change-plan] update', tenantId, err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'stripe_update_failed' }, { status: 500 })
  }

  await logAudit({
    tenantId,
    userId: ctx.userId,
    action: 'tenant_plan_change',
    tableName: 'tenant_subscriptions',
    recordId: tenantId,
    changes: {
      flow: 'change_plan_endpoint',
      from_plan_id: sub.plan_id,
      to_plan_code: planRes.data.code,
      cycle,
      stripe_subscription_id: updated.id,
    },
  })

  return NextResponse.json({
    ok: true,
    subscription_id: updated.id,
  })
}
