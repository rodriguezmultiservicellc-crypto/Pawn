'use client'

import Link from 'next/link'
import {
  ArrowRight,
  CheckCircle,
  ChatCircleText,
  Coins,
  CreditCard,
  EnvelopeSimple,
  PaperPlaneTilt,
  Star,
  Storefront,
  WarningCircle,
  WhatsappLogo,
  Plug,
  Clock,
  Lightning,
  ShieldCheck,
  ShoppingBag,
} from '@phosphor-icons/react'
import { CHANNEL_LABEL, type ChannelSummary } from '@/lib/channels/types'
import { useI18n } from '@/lib/i18n/context'
import { useCan } from '@/lib/permissions/context'
import {
  CONNECT_PATHS,
  type ConnectRedirectFlag,
  type ConnectStatus,
} from '@/lib/stripe/connect-status'
import { shortDate } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

export type IntegrationsView = {
  tenantId: string
  role: string | null
  hasRetail: boolean
  stripeConnect: {
    status: ConnectStatus
    /** Last 4 of the connected account id — never the full id. */
    accountIdSuffix: string | null
    connectedAt: string | null
    terminalLocationId: string | null
    chargesEnabled: boolean
    payoutsEnabled: boolean
    statusSyncedAt: string | null
    /** `?stripe=` flag set by the Connect routes on redirect back here. */
    flag: ConnectRedirectFlag | null
    /** settings.stripe_charge_mode (0087) — card charges may not use Connect at all. */
    chargeMode: 'connect' | 'own_key' | 'platform'
  }
  twilio: {
    connected: boolean
    accountSid: string | null
    smsFrom: string | null
    whatsappFrom: string | null
    messagingServiceSid: string | null
  }
  resend: {
    connected: boolean
    fromEmail: string | null
  }
  ebay: {
    connected: boolean
    ebayUserId: string | null
    environment: 'sandbox' | 'production' | null
    connectedAt: string | null
    disconnectedAt: string | null
  }
  googleReviews: {
    configured: boolean
    connected: boolean
    rating: number | null
    totalReviewCount: number | null
    lastError: string | null
  }
  orocut: {
    connected: boolean
    styleCount: number
    openOrders: number
  }
  /** Shopify / WooCommerce (patches/0275): one per kind, connected or not. */
  channels: ChannelSummary[]
  /** LeadsOnline web service login (patches/0123). */
  leadsonline: {
    connected: boolean
    storeId: string | null
    env: 'sandbox' | 'production'
  }
}

const OWNER_ROLES = new Set(['owner', 'chain_admin'])

export default function IntegrationsContent({
  view,
}: {
  view: IntegrationsView
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const can = useCan()
  const isOwner = !!view.role && OWNER_ROLES.has(view.role)

  const sc = view.stripeConnect
  // Not on Connect: card charges run on the RMS account or the shop's own
  // key — managed in Settings → Card reader, not here.
  const otherAccount = sc.chargeMode !== 'connect'
  const stripeAction = (() => {
    if (otherAccount) return { href: '/settings/card-reader', label: t.stripeConnect.action.manageCardPayments }
    switch (sc.status) {
      case 'connected':
        return {
          href: CONNECT_PATHS.dashboard,
          label: t.stripeConnect.action.openDashboard,
        }
      case 'onboarding_incomplete':
        return {
          href: CONNECT_PATHS.start,
          label: t.stripeConnect.action.continueOnboarding,
        }
      default:
        return { href: CONNECT_PATHS.start, label: t.stripeConnect.action.connect }
    }
  })()
  const stripePill: PillStatus = otherAccount
    ? 'connected'
    : sc.status === 'connected'
      ? 'connected'
      : sc.status === 'onboarding_incomplete'
        ? 'incomplete'
        : 'disconnected'
  const bannerTone: 'ok' | 'warn' | 'error' | null = sc.flag
    ? sc.flag === 'connected'
      ? 'ok'
      : sc.flag === 'incomplete' || sc.flag === 'not_connected'
        ? 'warn'
        : 'error'
    : null

  return (
    <div className="space-y-6">
      <header>
        <div className="flex items-center gap-2 text-sm text-muted">
          <Link href="/settings" className="hover:text-foreground">
            Settings
          </Link>
          <span>/</span>
          <span className="text-foreground">Integrations</span>
        </div>
        <h1 className="font-display mt-1 flex items-center gap-2 text-2xl font-bold text-foreground">
          <Plug size={22} weight="bold" />
          Integrations
        </h1>
        <p className="text-sm text-muted">
          Connect external services. Each integration uses per-tenant
          credentials — RMS never sees your secrets, and disconnecting one
          service has no effect on the others.
        </p>
      </header>

      {sc.flag && bannerTone ? (
        <div
          role="status"
          className={
            bannerTone === 'ok'
              ? 'rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-foreground'
              : bannerTone === 'warn'
                ? 'rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-foreground'
                : 'rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-foreground'
          }
        >
          {t.stripeConnect.banner[sc.flag]}
        </div>
      ) : null}

      <section className="space-y-3">
        <Card
          icon={<CreditCard size={22} weight="regular" />}
          title={t.stripeConnect.title}
          tagline={t.stripeConnect.tagline}
          status={stripePill}
          statusLabel={otherAccount ? t.stripeConnect.status.otherAccount : t.stripeConnect.status[sc.status]}
          actionHref={stripeAction.href}
          actionLabel={stripeAction.label}
          actionExternal={!otherAccount}
          actionDisabled={!isOwner}
          actionDisabledReason={t.stripeConnect.ownerOnly}
        >
          <p className="mt-2 text-xs text-muted">
            {otherAccount
              ? sc.chargeMode === 'platform'
                ? t.stripeConnect.otherAccountPlatform
                : t.stripeConnect.otherAccountOwnKey
              : t.stripeConnect.help[sc.status]}
          </p>
          {sc.status !== 'not_connected' ? (
            <KvList
              rows={[
                {
                  k: t.stripeConnect.rows.account,
                  v: sc.accountIdSuffix
                    ? t.stripeConnect.rows.accountValue.replace(
                        '{suffix}',
                        sc.accountIdSuffix,
                      )
                    : '—',
                },
                {
                  k: t.stripeConnect.rows.connectedOn,
                  v: dateOnly(sc.connectedAt, timeZone),
                },
                {
                  k: t.stripeConnect.rows.charges,
                  v: sc.chargesEnabled
                    ? t.stripeConnect.rows.enabled
                    : t.stripeConnect.rows.pending,
                  icon: sc.chargesEnabled ? (
                    <CheckCircle size={11} weight="bold" />
                  ) : (
                    <Clock size={11} weight="bold" />
                  ),
                },
                {
                  k: t.stripeConnect.rows.payouts,
                  v: sc.payoutsEnabled
                    ? t.stripeConnect.rows.enabled
                    : t.stripeConnect.rows.pending,
                  icon: sc.payoutsEnabled ? (
                    <CheckCircle size={11} weight="bold" />
                  ) : (
                    <Clock size={11} weight="bold" />
                  ),
                },
                {
                  k: t.stripeConnect.rows.terminalLocation,
                  v: sc.terminalLocationId
                    ? shortId(sc.terminalLocationId)
                    : t.stripeConnect.rows.notPaired,
                },
                {
                  k: t.stripeConnect.rows.lastChecked,
                  v: sc.statusSyncedAt
                    ? dateOnly(sc.statusSyncedAt, timeZone)
                    : t.stripeConnect.rows.never,
                },
              ]}
            />
          ) : null}
        </Card>

        <Card
          icon={<ChatCircleText size={22} weight="regular" />}
          title="Twilio"
          tagline="SMS + WhatsApp customer reminders"
          status={view.twilio.connected ? 'connected' : 'disconnected'}
          actionHref="/settings/communications"
          actionLabel={view.twilio.connected ? 'Manage' : 'Configure'}
        >
          {view.twilio.connected ? (
            <KvList
              rows={[
                { k: 'Account SID', v: shortId(view.twilio.accountSid) },
                {
                  k: 'SMS from',
                  v: view.twilio.smsFrom ?? '—',
                  icon: <PaperPlaneTilt size={11} weight="bold" />,
                },
                {
                  k: 'WhatsApp from',
                  v: view.twilio.whatsappFrom ?? '—',
                  icon: <WhatsappLogo size={11} weight="bold" />,
                },
                {
                  k: 'Messaging service',
                  v: view.twilio.messagingServiceSid
                    ? shortId(view.twilio.messagingServiceSid)
                    : 'none',
                },
              ]}
            />
          ) : (
            <p className="mt-2 text-xs text-muted">
              Configure your Twilio account SID + auth token + sender numbers
              to enable SMS and WhatsApp reminder cron jobs.
            </p>
          )}
        </Card>

        <Card
          icon={<EnvelopeSimple size={22} weight="regular" />}
          title="Resend"
          tagline="Transactional email — pawn maturity, repair-ready, layaway"
          status={view.resend.connected ? 'connected' : 'disconnected'}
          actionHref="/settings/communications"
          actionLabel={view.resend.connected ? 'Manage' : 'Configure'}
        >
          {view.resend.connected ? (
            <KvList
              rows={[
                { k: 'From', v: view.resend.fromEmail ?? '—' },
                { k: 'API key', v: 'set' },
              ]}
            />
          ) : (
            <p className="mt-2 text-xs text-muted">
              Add a Resend API key + verified From address to enable email
              reminders.
            </p>
          )}
        </Card>

        {view.hasRetail ? (
          <Card
            icon={<Storefront size={22} weight="regular" />}
            title="eBay"
            tagline="Publish forfeited inventory to eBay listings"
            status={
              view.ebay.connected
                ? view.ebay.environment === 'production'
                  ? 'connected'
                  : 'sandbox'
                : 'disconnected'
            }
            actionHref="/settings/integrations/ebay"
            actionLabel={view.ebay.connected ? 'Manage' : 'Connect eBay'}
            actionDisabled={(!isOwner && !view.ebay.connected) || !can('settings.ebay')}
            actionDisabledReason="Owner-only"
          >
            {view.ebay.connected ? (
              <KvList
                rows={[
                  { k: 'eBay user', v: view.ebay.ebayUserId ?? '—' },
                  { k: 'Environment', v: view.ebay.environment ?? '—' },
                  { k: 'Connected', v: dateOnly(view.ebay.connectedAt, timeZone) },
                ]}
              />
            ) : (
              <p className="mt-2 text-xs text-muted">
                Listings are scaffolded but real publish requires production
                eBay developer approval. See the eBay setup page for the
                12-step go-live checklist.
              </p>
            )}
          </Card>
        ) : null}

        {/* Shopify (C2, patches/0276) opens its own page — connect there;
            WooCommerce is C3: Not connected, and why. */}
        {view.hasRetail
          ? view.channels.map((ch) => (
              <Card
                key={ch.kind}
                icon={<ShoppingBag size={22} weight="regular" />}
                title={CHANNEL_LABEL[ch.kind]}
                tagline={t.salesChannels.taglines[ch.kind]}
                status={ch.status === 'connected' ? 'connected' : ch.status === 'error' ? 'incomplete' : 'disconnected'}
                statusLabel={t.salesChannels.status[ch.status]}
                actionHref={ch.kind === 'shopify' ? '/settings/integrations/shopify' : '/settings/integrations'}
                actionLabel={ch.kind === 'shopify' ? t.salesChannels.openSettings : t.salesChannels.connectSoon}
                actionDisabled={ch.kind !== 'shopify'}
                actionDisabledReason={t.salesChannels.connectSoon}
              >
                {ch.status === 'disconnected' ? (
                  <p className="mt-2 text-xs text-muted">
                    {ch.kind === 'shopify' ? t.salesChannels.shopify.connectHelp : t.salesChannels.notConnectedHelp}
                  </p>
                ) : (
                  <KvList
                    rows={[
                      { k: t.salesChannels.liveListings, v: String(ch.liveListings) },
                      { k: t.salesChannels.lastOk, v: dateOnly(ch.lastOkAt, timeZone) },
                      ...(ch.lastError ? [{ k: t.salesChannels.lastError, v: ch.lastError }] : []),
                    ]}
                  />
                )}
                <p className="mt-2 text-xs text-muted">{t.salesChannels.windowWarning}</p>
              </Card>
            ))
          : null}

        <Card
          icon={<Star size={22} weight="regular" />}
          title="Google Reviews"
          tagline="Show your Google rating and recent reviews on your public landing page"
          status={
            view.googleReviews.connected
              ? 'connected'
              : 'disconnected'
          }
          actionHref="/settings/integrations/google-reviews"
          actionLabel="Manage"
          actionDisabled={!isOwner}
          actionDisabledReason="Owner-only"
        >
          {view.googleReviews.connected ? (
            <KvList
              rows={[
                {
                  k: 'Rating',
                  v:
                    view.googleReviews.rating != null
                      ? `${view.googleReviews.rating.toFixed(1)} ★`
                      : '—',
                },
                {
                  k: 'Reviews',
                  v:
                    view.googleReviews.totalReviewCount != null
                      ? String(view.googleReviews.totalReviewCount)
                      : '—',
                },
              ]}
            />
          ) : view.googleReviews.configured && view.googleReviews.lastError ? (
            <p className="text-sm text-danger">
              Last sync failed: {view.googleReviews.lastError}
            </p>
          ) : (
            <p className="text-sm text-muted">Not connected</p>
          )}
        </Card>

        <Card
          icon={<Lightning size={22} weight="regular" />}
          title={t.orocut.title}
          tagline={t.orocut.cardTagline}
          status={view.orocut.connected ? 'connected' : 'disconnected'}
          statusLabel={view.orocut.connected ? t.orocut.statusConnected : t.orocut.statusNotConnected}
          actionHref="/settings/integrations/orocut"
          actionLabel={view.orocut.connected ? t.orocut.manage : t.orocut.configure}
          actionDisabled={!isOwner}
          actionDisabledReason={t.orocut.ownerOnly}
        >
          {view.orocut.connected ? (
            <KvList
              rows={[
                { k: t.orocut.openOrdersLabel, v: String(view.orocut.openOrders) },
                { k: t.orocut.stylesLabel, v: String(view.orocut.styleCount) },
              ]}
            />
          ) : (
            <p className="mt-2 text-xs text-muted">{t.orocut.cardHelp}</p>
          )}
        </Card>

        <Card
          icon={<ShieldCheck size={22} weight="regular" />}
          title={t.leadsonline.title}
          tagline={t.leadsonline.cardTagline}
          status={view.leadsonline.connected ? 'connected' : 'disconnected'}
          statusLabel={view.leadsonline.connected ? t.leadsonline.statusConnected : t.leadsonline.statusNotConnected}
          actionHref="/settings/integrations/leadsonline"
          actionLabel={view.leadsonline.connected ? t.leadsonline.manage : t.leadsonline.configure}
          actionDisabled={!isOwner}
          actionDisabledReason={t.leadsonline.ownerOnly}
        >
          {view.leadsonline.connected ? (
            <KvList
              rows={[
                { k: t.leadsonline.storeId, v: view.leadsonline.storeId ?? '—' },
                {
                  k: t.leadsonline.env,
                  v: view.leadsonline.env === 'production' ? t.leadsonline.envProduction : t.leadsonline.envSandbox,
                },
              ]}
            />
          ) : (
            <p className="mt-2 text-xs text-muted">{t.leadsonline.cardHelp}</p>
          )}
        </Card>

        <Card
          icon={<Coins size={22} weight="regular" />}
          title="Bullion spot prices"
          tagline="Live gold / silver / platinum / palladium prices for melt-value math"
          status="available"
          actionHref="/inventory/spot-prices"
          actionLabel="Manage overrides"
        >
          <p className="mt-2 text-xs text-muted">
            Spot prices are pulled platform-wide on a cron — every tenant
            sees the same source-of-truth values. Configure your shop&apos;s
            pay-rate multiplier (e.g. 0.85 of spot) on the spot-prices
            page.
          </p>
        </Card>
      </section>
    </div>
  )
}

type PillStatus =
  | 'connected'
  | 'incomplete'
  | 'disconnected'
  | 'sandbox'
  | 'available'

function Card({
  icon,
  title,
  tagline,
  status,
  statusLabel,
  actionHref,
  actionLabel,
  actionExternal,
  actionDisabled,
  actionDisabledReason,
  children,
}: {
  icon: React.ReactNode
  title: string
  tagline: string
  status: PillStatus
  /** Override the pill text (i18n). Defaults to the English status word. */
  statusLabel?: string
  actionHref: string
  actionLabel: string
  /**
   * Render a plain anchor instead of <Link>. Required for route handlers
   * that 302 off-site (Stripe onboarding / dashboard) — a client-side
   * navigation would try to fetch an RSC payload from the redirect target.
   */
  actionExternal?: boolean
  actionDisabled?: boolean
  actionDisabledReason?: string
  children?: React.ReactNode
}) {
  const actionClass =
    'inline-flex items-center gap-1 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-background'
  return (
    <article className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 text-foreground">{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-foreground">{title}</h2>
              <p className="text-xs text-muted">{tagline}</p>
            </div>
            <StatusPill status={status} label={statusLabel} />
          </div>
          {children}
        </div>
        <div className="shrink-0">
          {actionDisabled ? (
            <span
              className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-xs text-muted/70"
              title={actionDisabledReason ?? 'Disabled'}
            >
              {actionLabel}
            </span>
          ) : actionExternal ? (
            <a href={actionHref} className={actionClass}>
              {actionLabel}
              <ArrowRight size={11} weight="bold" />
            </a>
          ) : (
            <Link href={actionHref} className={actionClass}>
              {actionLabel}
              <ArrowRight size={11} weight="bold" />
            </Link>
          )}
        </div>
      </div>
    </article>
  )
}

function StatusPill({
  status,
  label,
}: {
  status: PillStatus
  label?: string
}) {
  switch (status) {
    case 'connected':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-success">
          <CheckCircle size={10} weight="bold" />
          {label ?? 'Connected'}
        </span>
      )
    case 'incomplete':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warning">
          <Clock size={10} weight="bold" />
          {label ?? 'Incomplete'}
        </span>
      )
    case 'sandbox':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warning">
          <CheckCircle size={10} weight="bold" />
          {label ?? 'Sandbox'}
        </span>
      )
    case 'available':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">
          {label ?? 'Available'}
        </span>
      )
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">
          <WarningCircle size={10} weight="bold" />
          {label ?? 'Disconnected'}
        </span>
      )
  }
}

function KvList({
  rows,
}: {
  rows: Array<{ k: string; v: string; icon?: React.ReactNode }>
}) {
  return (
    <dl className="mt-2 grid grid-cols-1 gap-1 text-[11px] sm:grid-cols-2">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <dt className="text-muted">{r.k}:</dt>
          <dd className="flex items-center gap-1 truncate font-mono text-foreground">
            {r.icon ? <span className="text-muted">{r.icon}</span> : null}
            <span className="truncate">{r.v}</span>
          </dd>
        </div>
      ))}
    </dl>
  )
}

function shortId(id: string | null): string {
  if (!id) return '—'
  if (id.length <= 12) return id
  return `${id.slice(0, 6)}…${id.slice(-4)}`
}

function dateOnly(iso: string | null, timeZone: string): string {
  if (!iso) return '—'
  return shortDate(iso, timeZone)
}
