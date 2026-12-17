import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireOwner } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { getActivePlans } from '@/lib/saas/plans'
import { getTenantSubscription } from '@/lib/saas/subscriptions'
import { loadPromo } from '@/lib/saas/promo-server'
import { loadPlanUsersView } from '@/lib/saas/plan-users-server'
import { syncWebsiteReview, websiteReviewLink } from '@/lib/saas/website-review-server'
import BillingContent from './content'

export const dynamic = 'force-dynamic'

/**
 * Self-service billing for tenant owners. Shows the current plan +
 * status, the three plan tiers with monthly/yearly toggle, and recent
 * invoices. Upgrade / change-plan buttons hit /api/stripe/saas/checkout
 * and redirect to the hosted Stripe Checkout.
 *
 * Owner / chain_admin only — gated by requireOwner. Superadmins can
 * still hit /admin/billing for the multi-tenant operator view.
 */
export default async function StaffBillingPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  // Defense-in-depth role gate.
  await requireOwner(ctx.tenantId)

  const admin = createAdminClient()

  const [plans, subscription, invoicesRes, tenantRes] = await Promise.all([
    getActivePlans(),
    getTenantSubscription(ctx.tenantId),
    admin
      .from('billing_invoices')
      .select('*')
      .eq('tenant_id', ctx.tenantId)
      .order('created_at', { ascending: false })
      .limit(12),
    admin
      .from('tenants')
      .select('id, name, dba')
      .eq('id', ctx.tenantId)
      .maybeSingle(),
  ])

  // A failed read shows list prices: checkout decides again on its own.
  const readPromo = () =>
    loadPromo(ctx.tenantId!, admin).catch((e: unknown) => {
      console.error('[billing] promo read failed', e instanceof Error ? e.message : e)
      return null
    })
  let promo = await readPromo()

  // The promotion's two reviews (rule 76). The website one goes through
  // Tocoloro's reviews API: Sol asks whether the store has reviewed (recorded
  // when it has) and otherwise shows the store's personal link. Neither call
  // throws; not set up = no website link.
  let reviewLinks: { website: string | null; capterra: string | null } | null = null
  if (promo?.state.kind === 'running') {
    let website: string | null = null
    if (!promo.store.promo_review_website_at) {
      if (await syncWebsiteReview(ctx.tenantId, admin)) {
        promo = (await readPromo()) ?? promo
      } else {
        const { data: me } = await admin.from('profiles').select('language').eq('id', ctx.userId).maybeSingle()
        website = await websiteReviewLink(ctx.tenantId, me?.language === 'es' ? 'es' : 'en', admin)
        // "Already reviewed" came back from the link request: it is recorded now.
        if (!website) promo = (await readPromo()) ?? promo
      }
    }
    if (promo.state.kind === 'running') {
      reviewLinks = {
        website: promo.store.promo_review_website_at ? null : website,
        capterra: promo.store.promo_review_capterra_at ? null : promo.settings.reviewCapterraUrl,
      }
    }
  }

  // Users on the plan (rule 76). A failed read shows a line, never a 0.
  const planUsers = await loadPlanUsersView(ctx.tenantId).catch((e: unknown) => {
    console.error('[billing] plan users read failed', e instanceof Error ? e.message : e)
    return null
  })

  const currentPlan =
    subscription?.plan_id != null
      ? plans.find((p) => p.id === subscription.plan_id) ?? null
      : null

  return (
    <Suspense fallback={<div className="text-sm text-muted">Loading…</div>}>
      <BillingContent
        tenantId={ctx.tenantId}
        tenantName={tenantRes.data?.dba ?? tenantRes.data?.name ?? ''}
        plans={plans}
        subscription={subscription}
        currentPlan={currentPlan}
        invoices={invoicesRes.data ?? []}
        promoStore={promo?.applies ?? false}
        promo={promo ? { name: promo.settings.name, state: promo.state } : null}
        planUsers={planUsers}
        reviewLinks={reviewLinks}
        reviewsIn={
          promo ? { website: !!promo.store.promo_review_website_at, capterra: !!promo.store.promo_review_capterra_at } : null
        }
      />
    </Suspense>
  )
}
