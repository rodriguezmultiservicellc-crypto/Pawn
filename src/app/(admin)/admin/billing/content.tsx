'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowsClockwise, CaretDown, Check } from '@phosphor-icons/react'
import {
  setPromoPriceAction,
  setPromoReviewAction,
  setPromoSettingsAction,
  setTenantPlanAction,
  syncStripePlansAction,
  type SyncStripePlansState,
} from './actions'
import {
  formatCents,
  planFeatures,
  statusTone,
  type SubscriptionPlan,
  type TenantBillingRow,
} from '@/lib/saas/types'
import { shortDate } from '@/lib/format/money'
import { promoState, type PromoSettings } from '@/lib/saas/promo'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

export default function BillingContent({
  rows,
  plans,
  promo,
  reviewsApiReady = false,
}: {
  rows: TenantBillingRow[]
  plans: SubscriptionPlan[]
  promo: PromoSettings
  /** SOL_REVIEWS_API_KEY is set: the website review is checked through Tocoloro's reviews API. */
  reviewsApiReady?: boolean
}) {
  const [openId, setOpenId] = useState<string | null>(null)

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">Billing</h1>
          <p className="text-sm text-muted">
            Per-tenant subscription state. The webhook keeps these rows in
            sync with Stripe; the manual &ldquo;Set plan&rdquo; controls below are an
            override for support cases.
          </p>
        </div>
        <SyncStripeButton plans={plans} />
      </header>

      <PlanSummary plans={plans} promoName={promo.name} />

      <p className="rounded-xl border border-border bg-card p-4 text-sm text-foreground">
        Add-on prices &mdash; each website and premium style, each Shopify / WooCommerce store, and each
        extra user above a plan&rsquo;s users &mdash; are set on{' '}
        <Link href="/admin/billing/websites" className="font-semibold text-blue hover:underline">
          Add-ons billing
        </Link>
        .
      </p>

      <PromoPanel promo={promo} rows={rows} />

      <p className="rounded-xl border border-border bg-card p-4 text-sm text-foreground">
        <span className="font-semibold">Website review check: {reviewsApiReady ? 'set up' : 'not set up'}.</span>{' '}
        {reviewsApiReady
          ? 'Each promo store sees its personal review link on its Billing page and in the reminder email, and Sol ticks “Website review” by itself once the store has submitted one (any rating). The tick below still works by hand.'
          : 'Make a Reviews API key in Tocoloro’s admin (tenant Sol Jewelry Suite → Account → Reviews API keys) and save it on Vercel as SOL_REVIEWS_API_KEY, then redeploy. Until then, tick “Website review” by hand below.'}
      </p>

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-background text-left text-xs uppercase tracking-wide text-muted">
            <tr>
              <th className="px-3 py-2">Tenant</th>
              <th className="px-3 py-2">Plan</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Cycle</th>
              <th className="px-3 py-2">Trial / period ends</th>
              <th className="px-3 py-2">Last invoice</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted">
                  No tenants yet.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <BillingRow
                  key={r.tenant.id}
                  row={r}
                  plans={plans}
                  promo={promo}
                  open={openId === r.tenant.id}
                  onToggle={() =>
                    setOpenId(openId === r.tenant.id ? null : r.tenant.id)
                  }
                />
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  )
}

function PlanSummary({ plans, promoName }: { plans: SubscriptionPlan[]; promoName: string }) {
  if (plans.length === 0) return null
  return (
    <section className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {plans.map((p) => (
        <article
          key={p.id}
          className="rounded-xl border border-border bg-card p-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">{p.name}</h2>
            <span className="rounded-full bg-background px-2 py-0.5 font-mono text-xs text-muted">
              {p.code}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">{p.description}</p>
          <p className="mt-3 font-mono text-2xl text-foreground">
            {formatCents(p.price_monthly_cents)}
            <span className="ml-1 text-xs text-muted">/ mo</span>
          </p>
          {p.price_yearly_cents != null ? (
            <p className="text-xs text-muted">
              {formatCents(p.price_yearly_cents)} / yr
            </p>
          ) : null}
          {p.promo_price_monthly_cents != null ? (
            <p className="mt-1 text-xs text-foreground">
              {promoName} {formatCents(p.promo_price_monthly_cents)} / mo
              {p.promo_price_yearly_cents != null
                ? ` · ${formatCents(p.promo_price_yearly_cents)} / yr`
                : ''}
            </p>
          ) : null}
          {/* The plan's feature keys — what the server gates on (e.g.
              portal_link, portal_own_domain: the customer portal from the
              shop's website). */}
          <ul className="mt-3 flex flex-wrap gap-1" aria-label="Features">
            {planFeatures(p).map((f) => (
              <li
                key={f}
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                  f.startsWith('portal_') ? 'bg-gold/15 text-foreground' : 'bg-background text-muted'
                }`}
              >
                {f}
              </li>
            ))}
          </ul>
          <dl className="mt-3 space-y-0.5 font-mono text-[10px] text-muted">
            <div className="flex justify-between">
              <dt>product</dt>
              <dd className={p.stripe_product_id ? 'text-foreground' : 'text-warning'}>
                {p.stripe_product_id ?? 'not synced'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt>price/mo</dt>
              <dd
                className={
                  p.stripe_price_monthly_id ? 'text-foreground' : 'text-warning'
                }
              >
                {p.stripe_price_monthly_id ?? 'not synced'}
              </dd>
            </div>
            {p.promo_price_monthly_cents != null ? (
              <div className="flex justify-between">
                <dt>promo</dt>
                <dd
                  className={
                    p.stripe_promo_price_monthly_id && p.stripe_promo_price_yearly_id
                      ? 'text-foreground'
                      : 'text-warning'
                  }
                >
                  {p.stripe_promo_price_monthly_id && p.stripe_promo_price_yearly_id
                    ? 'synced'
                    : 'not synced'}
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between">
              <dt>price/yr</dt>
              <dd
                className={
                  p.stripe_price_yearly_id ? 'text-foreground' : 'text-warning'
                }
              >
                {p.stripe_price_yearly_id ?? 'not synced'}
              </dd>
            </div>
          </dl>
        </article>
      ))}
    </section>
  )
}

function SyncStripeButton({ plans }: { plans: SubscriptionPlan[] }) {
  const [pending, startTransition] = useTransition()
  const [state, setState] = useState<SyncStripePlansState>({})

  const allSynced =
    plans.length > 0 &&
    plans.every(
      (p) =>
        p.stripe_product_id &&
        p.stripe_price_monthly_id &&
        p.stripe_price_yearly_id &&
        (p.promo_price_monthly_cents == null || p.stripe_promo_price_monthly_id) &&
        (p.promo_price_yearly_cents == null || p.stripe_promo_price_yearly_id),
    )

  const onClick = () => {
    setState({})
    startTransition(async () => {
      const res = await syncStripePlansAction({}, new FormData())
      setState(res)
    })
  }

  return (
    <div className="flex items-start gap-3">
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm font-medium text-foreground hover:bg-background disabled:opacity-50"
        title="Idempotent fetch-or-create of Stripe products + prices for every plan."
      >
        <ArrowsClockwise
          size={14}
          weight="bold"
          className={pending ? 'animate-spin' : ''}
        />
        {pending
          ? 'Syncing…'
          : allSynced
            ? 'Re-sync Stripe'
            : 'Sync Stripe products'}
      </button>
      {state.error ? (
        <span className="rounded-md border border-danger/30 bg-danger/5 px-2 py-1 text-xs text-danger">
          {state.error}
        </span>
      ) : null}
      {state.report ? (
        <div className="rounded-md border border-success/30 bg-success/5 px-3 py-2 text-xs text-success">
          <div className="font-semibold">
            Synced {state.report.plans.length} plan
            {state.report.plans.length === 1 ? '' : 's'}
          </div>
          <ul className="mt-1 space-y-0.5 font-mono text-[10px]">
            {state.report.plans.map((p) => (
              <li key={p.code}>
                <span className="font-bold">{p.code}</span>: product{' '}
                {p.productAction} · monthly {p.monthlyAction} · yearly{' '}
                {p.yearlyAction} · promo {p.promoMonthlyAction} /{' '}
                {p.promoYearlyAction}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function BillingRow({
  row,
  plans,
  promo,
  open,
  onToggle,
}: {
  row: TenantBillingRow
  plans: SubscriptionPlan[]
  promo: PromoSettings
  open: boolean
  onToggle: () => void
}) {
  const timeZone = useShopTimeZone()
  const sub = row.subscription
  const status = sub?.status ?? null
  const tone = status ? statusTone(status) : 'muted'
  const toneClass =
    tone === 'success'
      ? 'bg-success/10 text-success'
      : tone === 'warning'
        ? 'bg-warning/10 text-warning'
        : tone === 'error'
          ? 'bg-danger/10 text-danger'
          : 'bg-background text-muted'

  const periodEndsAt = sub?.trial_ends_at ?? sub?.current_period_end ?? null

  return (
    <>
      <tr className="hover:bg-background/40">
        <td className="px-3 py-2">
          <div className="font-medium text-foreground">{row.tenant.name}</div>
          <div className="font-mono text-xs text-muted">
            {row.tenant.id.slice(0, 8)} · {row.tenant.tenant_type ?? '—'}
            {row.tenant.comp ? ' · comp' : ''}
          </div>
          <PromoControls tenant={row.tenant} promo={promo} />
        </td>
        <td className="px-3 py-2">
          {row.plan ? (
            <span className="rounded-md bg-background px-2 py-0.5 text-xs">
              {row.plan.name}
            </span>
          ) : (
            <span className="text-muted">—</span>
          )}
        </td>
        <td className="px-3 py-2">
          {status ? (
            <span
              className={`rounded-md px-2 py-0.5 text-xs uppercase tracking-wide ${toneClass}`}
            >
              {status.replace(/_/g, ' ')}
            </span>
          ) : (
            <span className="text-muted">—</span>
          )}
        </td>
        <td className="px-3 py-2 text-xs text-muted">
          {sub?.billing_cycle ?? '—'}
        </td>
        <td className="px-3 py-2 font-mono text-xs text-foreground">
          {periodEndsAt ? shortDate(periodEndsAt, timeZone) : '—'}
        </td>
        <td className="px-3 py-2 font-mono text-xs text-foreground">
          {sub?.last_invoice_amount_cents != null
            ? formatCents(sub.last_invoice_amount_cents)
            : '—'}
          {sub?.last_invoice_paid_at ? (
            <span className="ml-1 text-muted">
              · {shortDate(sub.last_invoice_paid_at, timeZone)}
            </span>
          ) : null}
        </td>
        <td className="px-3 py-2 text-right">
          <button
            type="button"
            onClick={onToggle}
            className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-foreground hover:bg-background"
          >
            {open ? 'Close' : 'Set plan'}
            <CaretDown
              size={12}
              weight="bold"
              className={`transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </button>
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={7} className="border-t border-border bg-background/30 p-4">
            <SetPlanForm
              tenantId={row.tenant.id}
              currentPlanId={row.plan?.id ?? null}
              currentStatus={sub?.status ?? 'trialing'}
              currentCycle={sub?.billing_cycle ?? 'monthly'}
              plans={plans}
              onDone={onToggle}
            />
          </td>
        </tr>
      ) : null}
    </>
  )
}

function SetPlanForm({
  tenantId,
  currentPlanId,
  currentStatus,
  currentCycle,
  plans,
  onDone,
}: {
  tenantId: string
  currentPlanId: string | null
  currentStatus: string
  currentCycle: string
  plans: SubscriptionPlan[]
  onDone: () => void
}) {
  const [pending, startTransition] = useTransition()
  const [state, setState] = useState<{ error?: string; ok?: boolean }>({})

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    startTransition(async () => {
      const result = await setTenantPlanAction({}, formData)
      setState(result)
      if (result.ok) {
        setTimeout(onDone, 600)
      }
    })
  }

  return (
    <form onSubmit={onSubmit} className="grid grid-cols-1 gap-3 md:grid-cols-5">
      <input type="hidden" name="tenant_id" value={tenantId} />
      <Field label="Plan">
        <select
          name="plan_id"
          defaultValue={currentPlanId ?? plans[0]?.id ?? ''}
          className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-sm"
          required
        >
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.code})
            </option>
          ))}
        </select>
      </Field>
      <Field label="Status">
        <select
          name="status"
          defaultValue={currentStatus}
          className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-sm"
        >
          <option value="trialing">trialing</option>
          <option value="active">active</option>
          <option value="past_due">past_due</option>
          <option value="cancelled">cancelled</option>
          <option value="unpaid">unpaid</option>
          <option value="incomplete">incomplete</option>
          <option value="incomplete_expired">incomplete_expired</option>
        </select>
      </Field>
      <Field label="Cycle">
        <select
          name="billing_cycle"
          defaultValue={currentCycle}
          className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-sm"
        >
          <option value="monthly">monthly</option>
          <option value="yearly">yearly</option>
        </select>
      </Field>
      <Field label="Trial days (if trialing)">
        <input
          type="number"
          name="trial_days"
          min={0}
          max={365}
          defaultValue={14}
          className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-sm font-mono"
        />
      </Field>
      <div className="flex items-end gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-gold px-3 py-1.5 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          {pending ? 'Saving…' : 'Apply'}
        </button>
        {state.ok ? (
          <span className="inline-flex items-center gap-1 text-xs text-success">
            <Check size={14} weight="bold" /> Saved
          </span>
        ) : null}
        {state.error ? (
          <span className="text-xs text-danger">{state.error}</span>
        ) : null}
      </div>
    </form>
  )
}

function Field({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs uppercase tracking-wide text-muted">{label}</span>
      {children}
    </label>
  )
}

/** What a promo refusal code means (Admin is English only). */
function promoErrorText(code: string): string {
  if (code.startsWith('promo_price_limit:')) {
    const [, state, n] = code.split(':')
    return `${state} already has ${n} stores on the promo`
  }
  if (code.startsWith('promo_price_closed:')) return `the offer closed on ${code.split(':')[1]}`
  if (code === 'promo_price_no_state') return 'the store has no state set (Settings > Compliance)'
  return code
}

/**
 * The promo on one store (patches/0289): on / off (refused past the state's
 * limit or after the offer closed), where it stands, and the two reviews
 * that let it keep the price after the months.
 */
function PromoControls({ tenant, promo }: { tenant: TenantBillingRow['tenant']; promo: PromoSettings }) {
  const timeZone = useShopTimeZone()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const now = new Date().toISOString()
  const state = promoState(tenant, promo, now.slice(0, 10), now)
  const run = (fn: () => Promise<{ error?: string }>) => {
    setError(null)
    startTransition(async () => {
      const res = await fn()
      if (res.error) setError(promoErrorText(res.error))
    })
  }
  const status =
    state.kind === 'not_started'
      ? 'not subscribed yet'
      : state.kind === 'closed'
        ? 'joined too late: list price'
        : state.kind === 'running'
          ? `until ${shortDate(state.endsAt, timeZone)}`
          : state.kind === 'kept'
            ? 'kept: both reviews in'
            : state.kind === 'ended'
              ? 'ended: list price'
              : null
  return (
    <div className="mt-1 space-y-0.5 text-xs text-foreground">
      <label className="inline-flex items-center gap-1.5">
        <input
          type="checkbox"
          checked={tenant.promo_price}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.checked
            run(() => setPromoPriceAction(tenant.id, next))
          }}
          className="h-3.5 w-3.5 rounded border-border"
        />
        {promo.name}
        {status ? <span className="text-muted">· {status}</span> : null}
      </label>
      {tenant.promo_price ? (
        <div className="flex gap-3 pl-5">
          {(['capterra', 'website'] as const).map((kind) => {
            const at = kind === 'capterra' ? tenant.promo_review_capterra_at : tenant.promo_review_website_at
            return (
              <label key={kind} className="inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={!!at}
                  disabled={pending}
                  onChange={(e) => {
                    const next = e.target.checked
                    run(() => setPromoReviewAction(tenant.id, kind, next))
                  }}
                  className="h-3 w-3 rounded border-border"
                />
                {kind === 'capterra' ? 'Capterra review' : 'Website review'}
              </label>
            )
          })}
        </div>
      ) : null}
      {error ? <div className="text-danger">{error}</div> : null}
    </div>
  )
}

/** The promo's settings and how many stores each state has on it. */
function PromoPanel({ promo, rows }: { promo: PromoSettings; rows: TenantBillingRow[] }) {
  const [pending, startTransition] = useTransition()
  const [msg, setMsg] = useState<{ ok?: boolean; error?: string }>({})
  const byState = new Map<string, number>()
  for (const r of rows) {
    if (!r.tenant.promo_price) continue
    const k = r.tenant.jurisdiction_code ?? '—'
    byState.set(k, (byState.get(k) ?? 0) + 1)
  }
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const fd = new FormData(e.currentTarget)
    setMsg({})
    startTransition(async () => {
      const res = await setPromoSettingsAction({
        name: String(fd.get('name') ?? ''),
        perState: Number.parseInt(String(fd.get('per_state') ?? ''), 10),
        months: Number.parseInt(String(fd.get('months') ?? ''), 10),
        openUntil: String(fd.get('open_until') ?? ''),
        reviewCapterraUrl: String(fd.get('review_capterra_url') ?? ''),
        reviewWebsiteUrl: String(fd.get('review_website_url') ?? ''),
      })
      setMsg(res)
    })
  }
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="text-base font-semibold text-foreground">Promotion</h2>
      <p className="mt-1 text-xs text-muted">
        A store on the promo pays each plan&rsquo;s promo price for the months below, counted from the
        day its subscription starts. With a Capterra review AND a website review it keeps the price for
        life while subscribed; without both, Sol moves it to the list price when the months end. A store
        must join by the last day. A month before the end, a store still missing a review gets one
        email reminder (with the links below, when set). Tick it on a store&rsquo;s row below once the
        review EXISTS &mdash; any rating counts, good or bad (the FTC review rule: the discount may never
        depend on what the review says).
      </p>
      <form onSubmit={onSubmit} className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-5">
        <Field label="Name">
          <input name="name" defaultValue={promo.name} maxLength={60} className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-sm" />
        </Field>
        <Field label="Stores per state">
          <input name="per_state" type="number" min={0} max={9999} defaultValue={promo.perState} className="w-full rounded-md border border-border bg-card px-2 py-1.5 font-mono text-sm" />
        </Field>
        <Field label="Months">
          <input name="months" type="number" min={0} max={120} defaultValue={promo.months} className="w-full rounded-md border border-border bg-card px-2 py-1.5 font-mono text-sm" />
        </Field>
        <Field label="Last day to join">
          <input name="open_until" type="date" defaultValue={promo.openUntil ?? ''} className="w-full rounded-md border border-border bg-card px-2 py-1.5 font-mono text-sm" />
        </Field>
        <div className="md:col-span-2">
          <Field label="Capterra review link (in the reminder email)">
            <input name="review_capterra_url" type="url" defaultValue={promo.reviewCapterraUrl ?? ''} placeholder="https://www.capterra.com/…" className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-sm" />
          </Field>
        </div>
        <div className="md:col-span-2">
          <Field label="Website review link (in the reminder email)">
            <input name="review_website_url" type="url" defaultValue={promo.reviewWebsiteUrl ?? ''} placeholder="https://soljewelrysuite.com/…" className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-sm" />
          </Field>
        </div>
        <div className="flex items-end gap-2">
          <button type="submit" disabled={pending} className="rounded-md bg-gold px-3 py-1.5 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50">
            {pending ? 'Saving…' : 'Save'}
          </button>
          {msg.ok ? <span className="text-xs text-success">Saved</span> : null}
          {msg.error ? <span className="text-xs text-danger">{msg.error}</span> : null}
        </div>
      </form>
      <p className="mt-3 text-xs text-muted">
        On the promo now:{' '}
        {byState.size === 0
          ? 'none'
          : [...byState].map(([st, n]) => `${st} ${n} of ${promo.perState}`).join(' · ')}
      </p>
    </section>
  )
}
