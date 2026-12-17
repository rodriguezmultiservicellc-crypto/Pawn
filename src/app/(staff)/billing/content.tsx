'use client'

import { useState, useTransition } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { setSubscriptionCancelAction } from './actions'
import { Check, ArrowSquareOut, CheckCircle, Warning } from '@phosphor-icons/react'
import {
  formatCents,
  isTrialing,
  planFeatures,
  planLimit,
  statusTone,
  trialDaysRemaining,
  type SubscriptionPlan,
  type TenantSubscription,
} from '@/lib/saas/types'
import type { Database } from '@/types/database'
import { planPrice, type PromoState } from '@/lib/saas/promo'
import { useI18n } from '@/lib/i18n/context'
import { shortDate } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { PlanUsersCard } from '@/components/team/PlanUsersCard'
import type { PlanUsersView } from '@/lib/saas/plan-users-server'

type BillingInvoice = Database['public']['Tables']['billing_invoices']['Row']

export default function BillingContent({
  tenantId,
  tenantName,
  plans,
  subscription,
  currentPlan,
  invoices,
  promoStore = false,
  promo = null,
  planUsers = null,
  reviewLinks = null,
  reviewsIn = null,
}: {
  /** While the promo runs: the links of the reviews still missing (null = none to show). */
  reviewLinks?: { website: string | null; capterra: string | null } | null
  /** Which of the promo's two reviews Sol has on file. */
  reviewsIn?: { website: boolean; capterra: boolean } | null
  /** Users on the plan (rule 76); null = not read. */
  planUsers?: PlanUsersView | null
  /** Where the store stands on the promo (patches/0289); null = not read. */
  promo?: { name: string; state: PromoState } | null
  /** The store pays the plans' promo prices right now (promoApplies). */
  promoStore?: boolean
  tenantId: string
  tenantName: string
  plans: SubscriptionPlan[]
  subscription: TenantSubscription | null
  currentPlan: SubscriptionPlan | null
  invoices: BillingInvoice[]
}) {
  const params = useSearchParams()
  const showSuccess = params.get('session_id') !== null
  const showCancelled = params.get('cancelled') === '1'
  const showChanged = params.get('changed') === '1'

  const [cycle, setCycle] = useState<'monthly' | 'yearly'>(
    subscription?.billing_cycle === 'yearly' ? 'yearly' : 'monthly',
  )

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">Billing</h1>
        <p className="text-sm text-muted">
          Subscription plan and invoices for{' '}
          <span className="font-medium text-foreground">{tenantName}</span>.
        </p>
      </header>

      {promo ? <PromoBanner name={promo.name} state={promo.state} reviewLinks={reviewLinks} reviewsIn={reviewsIn} /> : null}

      <PlanUsersCard view={planUsers} billingLink={false} />

      {showSuccess ? (
        <Banner kind="success">
          Checkout completed — your plan will update once Stripe confirms the
          subscription (usually within a few seconds).
        </Banner>
      ) : null}
      {showCancelled ? (
        <Banner kind="warning">
          Checkout was cancelled. No charge was made.
        </Banner>
      ) : null}
      {showChanged ? (
        <Banner kind="success">
          Plan change submitted. Stripe will reflect the new plan within
          a few seconds. The pro-rated invoice (if any) will appear in
          your invoice history below.
        </Banner>
      ) : null}

      <CurrentPlanCard
        subscription={subscription}
        currentPlan={currentPlan}
        invoices={invoices}
      />

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-foreground">
            {currentPlan ? 'Change plan' : 'Choose a plan'}
          </h2>
          <CycleToggle value={cycle} onChange={setCycle} />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {plans.map((p) => (
            <PlanCard
              key={p.id}
              plan={p}
              promoStore={promoStore}
              cycle={cycle}
              isCurrent={p.id === currentPlan?.id}
              hasActiveSubscription={
                !!subscription?.stripe_subscription_id &&
                (subscription.status === 'active' ||
                  subscription.status === 'trialing' ||
                  subscription.status === 'past_due')
              }
              currentCycle={subscription?.billing_cycle ?? null}
              tenantId={tenantId}
            />
          ))}
        </div>
      </section>

      <InvoicesSection invoices={invoices} />
    </div>
  )
}

function Banner({
  kind,
  children,
}: {
  kind: 'success' | 'warning'
  children: React.ReactNode
}) {
  const cls =
    kind === 'success'
      ? 'border-success/30 bg-success/5 text-success'
      : 'border-warning/30 bg-warning/5 text-warning'
  const Icon = kind === 'success' ? CheckCircle : Warning
  return (
    <div
      className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${cls}`}
    >
      <Icon size={16} weight="bold" className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  )
}

function CurrentPlanCard({
  subscription,
  currentPlan,
  invoices,
}: {
  subscription: TenantSubscription | null
  currentPlan: SubscriptionPlan | null
  invoices: BillingInvoice[]
}) {
  const timeZone = useShopTimeZone()
  if (!subscription || !currentPlan) {
    return (
      <section className="rounded-xl border border-border bg-card p-5">
        <p className="text-sm text-muted">
          No subscription yet. Pick a plan below to start a Stripe Checkout.
        </p>
      </section>
    )
  }

  const tone = statusTone(subscription.status)
  const toneCls =
    tone === 'success'
      ? 'bg-success/10 text-success'
      : tone === 'warning'
        ? 'bg-warning/10 text-warning'
        : tone === 'error'
          ? 'bg-danger/10 text-danger'
          : 'bg-background text-muted'

  const trialDays = isTrialing(subscription)
    ? trialDaysRemaining(subscription)
    : null

  const lastInvoice = invoices[0] ?? null

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-bold text-foreground">{currentPlan.name}</h2>
        <span
          className={`rounded-md px-2 py-0.5 text-xs uppercase tracking-wide ${toneCls}`}
        >
          {subscription.status.replace(/_/g, ' ')}
        </span>
        <span className="rounded-full bg-background px-2 py-0.5 font-mono text-xs text-muted">
          {subscription.billing_cycle}
        </span>
      </div>

      <p className="mt-2 text-sm text-muted">{currentPlan.description}</p>

      <dl className="mt-4 grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
        <Stat
          label="Price"
          value={
            subscription.billing_cycle === 'yearly'
              ? `${formatCents(currentPlan.price_yearly_cents)} / yr`
              : `${formatCents(currentPlan.price_monthly_cents)} / mo`
          }
        />
        {trialDays != null ? (
          <Stat
            label="Trial ends"
            value={`${trialDays} day${trialDays === 1 ? '' : 's'}`}
          />
        ) : subscription.current_period_end ? (
          <Stat
            label="Renews"
            value={shortDate(subscription.current_period_end, timeZone)}
          />
        ) : null}
        {lastInvoice ? (
          <Stat
            label="Last invoice"
            value={`${formatCents(lastInvoice.amount_cents)}${
              lastInvoice.paid_at
                ? ` · ${shortDate(lastInvoice.paid_at, timeZone)}`
                : ''
            }`}
          />
        ) : null}
        {subscription.cancel_at_period_end ? (
          <Stat label="Cancels" value="at period end" tone="warning" />
        ) : null}
      </dl>
      <CancelSubscription subscription={subscription} />
    </section>
  )
}

function Stat({
  label,
  value,
  tone = 'default',
}: {
  label: string
  value: string | number
  tone?: 'default' | 'warning'
}) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
      <dd
        className={`mt-0.5 font-mono text-sm ${
          tone === 'warning' ? 'text-warning' : 'text-foreground'
        }`}
      >
        {value}
      </dd>
    </div>
  )
}

function CycleToggle({
  value,
  onChange,
}: {
  value: 'monthly' | 'yearly'
  onChange: (v: 'monthly' | 'yearly') => void
}) {
  return (
    <div className="inline-flex rounded-md border border-border bg-card p-0.5 text-xs">
      <button
        type="button"
        onClick={() => onChange('monthly')}
        className={`rounded px-3 py-1 ${
          value === 'monthly'
            ? 'bg-navy text-white'
            : 'text-muted hover:text-foreground'
        }`}
      >
        Monthly
      </button>
      <button
        type="button"
        onClick={() => onChange('yearly')}
        className={`rounded px-3 py-1 ${
          value === 'yearly'
            ? 'bg-navy text-white'
            : 'text-muted hover:text-foreground'
        }`}
      >
        Yearly
        <span className="ml-1 text-success/80">Save</span>
      </button>
    </div>
  )
}

function PlanCard({
  plan,
  cycle,
  isCurrent,
  hasActiveSubscription,
  currentCycle,
  tenantId,
  promoStore,
}: {
  promoStore: boolean
  plan: SubscriptionPlan
  cycle: 'monthly' | 'yearly'
  isCurrent: boolean
  hasActiveSubscription: boolean
  currentCycle: 'monthly' | 'yearly' | null
  tenantId: string
}) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const price = planPrice(plan, cycle, promoStore)
  const priceCents = price.cents
  const features = planFeatures(plan)
  const limits = ['max_locations', 'max_users', 'max_active_loans']

  // No-op: same plan + same cycle.
  const isExactMatch = isCurrent && currentCycle === cycle

  // Helper: same plan + different cycle → "Switch cycle" label.
  function cycleSwitchOnly(
    _plan: SubscriptionPlan,
    targetCycle: 'monthly' | 'yearly',
    cardIsCurrent: boolean,
  ): boolean {
    return cardIsCurrent && currentCycle !== null && currentCycle !== targetCycle
  }

  // Path branches:
  //   - Existing active sub + different plan/cycle → change-plan endpoint
  //     (mutates subscription, no Stripe redirect).
  //   - No active sub OR cancelled → checkout endpoint (Stripe redirect).
  const willChangeInPlace = hasActiveSubscription && !isExactMatch

  const onChoose = () => {
    setError(null)
    startTransition(async () => {
      try {
        if (willChangeInPlace) {
          const res = await fetch('/api/stripe/saas/change-plan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              tenant_id: tenantId,
              plan_code: plan.code,
              cycle,
            }),
          })
          const json = (await res.json()) as {
            ok?: boolean
            no_op?: boolean
            error?: string
          }
          if (!res.ok || !json.ok) {
            setError(json.error ?? `http_${res.status}`)
            return
          }
          window.location.href = '/billing?changed=1'
          return
        }

        const res = await fetch('/api/stripe/saas/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tenant_id: tenantId,
            plan_code: plan.code,
            cycle,
            return_path: '/billing',
          }),
        })
        const json = (await res.json()) as { url?: string; error?: string }
        if (!res.ok || !json.url) {
          setError(json.error ?? `http_${res.status}`)
          return
        }
        window.location.href = json.url
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'unknown'
        setError(msg)
      }
    })
  }

  const cardCls = isCurrent
    ? 'border-gold/40 ring-2 ring-gold/10'
    : 'border-border'

  return (
    <article
      className={`flex flex-col rounded-lg border bg-card p-4 ${cardCls}`}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-foreground">{plan.name}</h3>
        {isCurrent ? (
          <span className="rounded-full bg-gold/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gold">
            Current
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-muted">{plan.description}</p>
      <p className="mt-3 font-mono text-2xl text-foreground">
        {priceCents == null ? (
          <span className="text-base text-muted">unavailable</span>
        ) : (
          <>
            {formatCents(priceCents)}
            <span className="ml-1 text-xs text-muted">
              / {cycle === 'monthly' ? 'mo' : 'yr'}
            </span>
            {price.promo && price.listCents != null ? (
              <span className="ml-2 text-sm text-muted line-through">{formatCents(price.listCents)}</span>
            ) : null}
          </>
        )}
      </p>

      {features.length > 0 ? (
        <ul className="mt-3 space-y-1 text-xs text-foreground/80">
          {features.slice(0, 6).map((f) => (
            <li key={f} className="flex items-center gap-1.5">
              <Check size={12} weight="bold" className="text-success" />
              <span>{prettyFeature(f)}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <ul className="mt-3 border-t border-border pt-3 text-[11px] text-muted space-y-0.5">
        {limits.map((k) => {
          const v = planLimit(plan, k)
          return (
            <li key={k} className="flex justify-between">
              <span>{prettyLimitLabel(k)}</span>
              <span className="font-mono text-foreground">
                {v == null ? 'unlimited' : v}
              </span>
            </li>
          )
        })}
      </ul>

      <div className="mt-4">
        <button
          type="button"
          onClick={onChoose}
          disabled={pending || priceCents == null || isExactMatch}
          className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-gold px-3 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
          title={
            isExactMatch
              ? 'You are already on this plan and cycle.'
              : undefined
          }
        >
          {pending
            ? willChangeInPlace
              ? 'Changing…'
              : 'Redirecting…'
            : isExactMatch
              ? 'Current plan'
              : willChangeInPlace
                ? cycleSwitchOnly(plan, cycle, isCurrent)
                  ? 'Switch cycle'
                  : 'Switch to this plan'
                : 'Choose'}
          {willChangeInPlace ? null : (
            <ArrowSquareOut size={12} weight="bold" />
          )}
        </button>
        {error ? (
          <p className="mt-1 text-xs text-danger">{error}</p>
        ) : null}
      </div>
    </article>
  )
}

function InvoicesSection({ invoices }: { invoices: BillingInvoice[] }) {
  const timeZone = useShopTimeZone()
  if (invoices.length === 0) {
    return null
  }
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold text-foreground">Recent invoices</h2>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-background text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Amount</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Period</th>
              <th className="px-3 py-2 text-right">Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {invoices.map((inv) => {
              const tone =
                inv.status === 'paid'
                  ? 'bg-success/10 text-success'
                  : inv.status === 'open' || inv.status === 'draft'
                    ? 'bg-warning/10 text-warning'
                    : 'bg-danger/10 text-danger'
              const period =
                inv.period_start && inv.period_end
                  ? `${shortDate(inv.period_start, timeZone)} – ${shortDate(inv.period_end, timeZone)}`
                  : '—'
              return (
                <tr key={inv.id}>
                  <td className="px-3 py-2 font-mono text-xs text-foreground">
                    {inv.paid_at
                      ? shortDate(inv.paid_at, timeZone)
                      : shortDate(inv.created_at, timeZone)}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-foreground">
                    {formatCents(inv.amount_cents)}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] uppercase tracking-wide ${tone}`}
                    >
                      {inv.status}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-muted">
                    {period}
                  </td>
                  <td className="px-3 py-2 text-right text-xs">
                    {inv.hosted_invoice_url ? (
                      <a
                        href={inv.hosted_invoice_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-foreground hover:underline"
                      >
                        View <ArrowSquareOut size={11} weight="bold" />
                      </a>
                    ) : inv.invoice_pdf_url ? (
                      <a
                        href={inv.invoice_pdf_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-foreground hover:underline"
                      >
                        PDF
                      </a>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const FEATURE_LABELS: Record<string, string> = {
  customers: 'Customer records',
  inventory: 'Inventory',
  pawn: 'Pawn loans',
  repair: 'Repair tickets',
  repair_tracking: 'Repair tracking page + ready reminders',
  pos: 'Retail POS',
  reports: 'Reports',
  audit_log: 'Audit log',
  communications: 'SMS/WhatsApp/Email',
  customer_portal: 'Customer portal',
  portal_link: 'Portal link for the website',
  portal_own_domain: 'Portal on your own address',
  appraisals: 'Appraisals',
  multi_shop: 'Multi-shop chain',
  chain_admin: 'Chain admin role',
  cross_shop_transfers: 'Cross-shop transfers',
  rollup_reporting: 'HQ rollup reporting',
}

function prettyFeature(code: string): string {
  return FEATURE_LABELS[code] ?? code.replace(/_/g, ' ')
}

const LIMIT_LABELS: Record<string, string> = {
  max_locations: 'Locations',
  max_users: 'Users',
  max_active_loans: 'Active loans',
}

function prettyLimitLabel(key: string): string {
  return LIMIT_LABELS[key] ?? key.replace(/_/g, ' ')
}

/** Where the store stands on the promo (patches/0289). */
function PromoBanner({
  name,
  state,
  reviewLinks,
  reviewsIn,
}: {
  name: string
  state: PromoState
  reviewLinks: { website: string | null; capterra: string | null } | null
  reviewsIn: { website: boolean; capterra: boolean } | null
}) {
  const { t } = useI18n()
  const timeZone = useShopTimeZone()
  const p = t.billingPromo
  const day = (ymd: string) => shortDate(ymd + 'T12:00:00Z', timeZone)
  let text: string | null = null
  if (state.kind === 'not_started') {
    text = state.openUntil ? p.notStarted.replace('{date}', day(state.openUntil)) : p.notStartedNoDate
  } else if (state.kind === 'running') {
    text = p.running.replace('{date}', shortDate(state.endsAt, timeZone))
  } else if (state.kind === 'kept') {
    text = p.kept
  } else if (state.kind === 'ended') {
    text = p.ended.replace('{date}', shortDate(state.endedAt, timeZone))
  } else if (state.kind === 'closed') {
    text = p.closed.replace('{date}', day(state.openUntil))
  }
  if (!text) return null
  return (
    <div role="status" className="rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-sm text-foreground">
      {text.replace('{name}', name)}
      {state.kind === 'running' && reviewsIn ? (
        <ul className="mt-2 space-y-1">
          {(['website', 'capterra'] as const).map((kind) => (
            <li key={kind} className="flex flex-wrap items-center gap-2">
              <span className={reviewsIn[kind] ? 'text-success' : 'text-foreground'}>
                {reviewsIn[kind] ? '✓' : '○'} {kind === 'website' ? p.reviewWebsite : p.reviewCapterra}
                {reviewsIn[kind] ? ` — ${p.reviewReceived}` : ''}
              </span>
              {!reviewsIn[kind] && reviewLinks?.[kind] ? (
                <a
                  href={reviewLinks[kind]!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-md bg-gold px-2.5 py-1 text-xs font-bold text-navy hover:bg-gold-2"
                >
                  {p.reviewWrite}
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

/**
 * Cancel at the end of the paid period, or take it back (Eddy, 2026-12-17:
 * self-service). Owner page only; the action decides again.
 */
function CancelSubscription({ subscription }: { subscription: TenantSubscription }) {
  const { t } = useI18n()
  const b = t.billingCancel
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  if (subscription.status === 'cancelled' || subscription.status === 'incomplete_expired') return null
  const end = subscription.current_period_end ?? subscription.trial_ends_at
  const endText = end ? shortDate(end, timeZone) : b.periodEnd

  const run = (cancel: boolean) => {
    setError(null)
    start(async () => {
      const r = await setSubscriptionCancelAction(cancel, reason)
      if (!r.ok) {
        setError(b.errors[r.error])
        return
      }
      setOpen(false)
      router.refresh()
    })
  }

  if (subscription.cancel_at_period_end) {
    return (
      <div className="mt-4 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">
        <p>{b.willEnd.replace('{date}', endText)}</p>
        <button
          type="button"
          disabled={pending}
          onClick={() => run(false)}
          className="mt-2 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          {pending ? b.working : b.keep}
        </button>
        {error ? <p role="alert" className="mt-2 text-sm text-danger">{error}</p> : null}
      </div>
    )
  }
  return (
    <div className="mt-4 border-t border-border pt-3">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="text-sm font-semibold text-muted hover:text-danger">
          {b.cancel}
        </button>
      ) : (
        <div className="space-y-3 rounded-xl border border-danger/30 bg-danger/5 p-3 text-sm text-foreground">
          <p className="font-semibold">{b.confirmTitle}</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>{b.pointWorks.replace('{date}', endText)}</li>
            <li>{b.pointNoCharge}</li>
            <li>{b.pointData}</li>
            <li>{b.pointBack}</li>
          </ul>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold">{b.reason}</span>
            <textarea
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => run(true)}
              className="rounded-xl border border-danger bg-danger px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
            >
              {pending ? b.working : b.confirm.replace('{date}', endText)}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => setOpen(false)}
              className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold"
            >
              {b.back}
            </button>
          </div>
          {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
        </div>
      )}
    </div>
  )
}
