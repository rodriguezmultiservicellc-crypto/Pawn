'use client'

import { createContext, useContext } from 'react'
import Link from 'next/link'
import {
  Coins,
  Wrench,
  CashRegister,
  CheckCircle,
  WarningCircle,
  Clock,
  ArrowRight,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { moneyText } from '@/lib/campaigns/model'
import { SETTINGS_CARD_ICON } from '@/components/settings/settings-card-icons'
import { useCan } from '@/lib/permissions/context'
import { fractionToPercent } from '@/lib/format/money'

export type SettingsHubView = {
  tenantId: string
  tenantName: string
  tenantType: string
  parentTenantId: string | null
  addressFilled: boolean
  contactFilled: boolean
  /** `clienteling` = the store's Sales CRM switch: it only decides the Sales CRM card, it is not one of the three modules of the box below. */
  modules: { pawn: boolean; repair: boolean; retail: boolean; clienteling: boolean }
  role: string | null
  integrations: {
    stripeConnect: { connected: boolean; billingEnabled: boolean }
    twilio: { connected: boolean }
    resend: { connected: boolean }
    ebay: { connected: boolean; environment: 'sandbox' | 'production' | null }
  }
  subscription: {
    planName: string | null
    status: string
    cycle: string
    trialEndsAt: string | null
    periodEndsAt: string | null
  } | null
  legalRules: {
    jurisdictionName: string | null
    graceDays: number
    buyHoldDays: number
  }
  /** Total sales tax rate (fraction) — the sum of the shop's active tax_rates. */
  salesTax: { rate: number }
  loyalty: { enabled: boolean }
  storeCredit: { enabled: boolean }
  consignment: { enabled: boolean; defaultCommissionPct: number }
  /** Paired Stripe Terminal reader (patches/0086), or null. */
  cardReader: { label: string | null } | null
  /** Cards the platform operator unticked for this store (patches/0230,
   *  Admin > Tenants > Menu). Display only. */
  hiddenCards: string[]
  /** How many ready-made messages the store offers its salespeople (Settings → Sales CRM). */
  clientelingSnippets: number
  /** Settings → Commissions (patches/0329): rates set; null = no key or not read. */
  commissionRates: number | null
  /** Settings → Text credit card (patches/0310): the balance in cents; null = not read. */
  textCreditCents: number | null
  /** Settings → Customer portal card (owner): the plan gives the website its "My account" link. */
  portal: { link: boolean; ownLive: boolean }
  /** AI phone answering is on: the Phone agent card (owner). `answered` = the store saved its answers. */
  phoneAgent: { answered: boolean } | null
  /** RingCentral phone system (patches/0324): null = the store does not have it. */
  phoneSystem: { connected: boolean; logging: boolean } | null
  /** Instagram (patches/0335): null = the switch is off, or not an owner. */
  social: { status: 'pending' | 'connected' | 'needs_reconnect' | 'disconnected' | 'none'; username: string | null } | null
  /** The store has shipping labels on (patches/0339). */
  shippingLabels: boolean
}

/** The store's unticked cards (patches/0230): a card in it is not drawn. */
const HiddenCards = createContext<ReadonlySet<string>>(new Set())

type CardStatus = 'configured' | 'needs_setup' | 'partial'

const OWNER_ROLES = new Set(['owner', 'chain_admin'])

export default function SettingsContent({ view }: { view: SettingsHubView }) {
  const { t } = useI18n()
  const h = t.settingsHub
  const integrationsConfigured = [
    view.integrations.stripeConnect.connected,
    view.integrations.twilio.connected,
    view.integrations.resend.connected,
    view.integrations.ebay.connected,
  ].filter(Boolean).length

  const enabledModules = [
    view.modules.pawn && h.modules.pawn,
    view.modules.repair && h.modules.repair,
    view.modules.retail && h.modules.retailShort,
  ].filter(Boolean) as string[]

  // Enum values from the DB; an unknown one falls back to its raw text.
  const tenantTypeLabel =
    (h.tenantTypes as Record<string, string>)[view.tenantType] ??
    view.tenantType.replace('_', ' ')
  const subscriptionDetail = view.subscription
    ? [
        view.subscription.planName ?? '—',
        (h.billing.statuses as Record<string, string>)[view.subscription.status] ??
          view.subscription.status,
        (h.billing.cycles as Record<string, string>)[view.subscription.cycle] ??
          view.subscription.cycle,
      ].join(' · ')
    : h.billing.noSubscription
  const tenantInfoDetail = [
    view.contactFilled ? h.tenantInfo.contactOk : h.tenantInfo.contactMissing,
    view.addressFilled ? h.tenantInfo.addressOk : h.tenantInfo.addressMissing,
  ].join(' · ')
  const tenantInfoStatus: CardStatus =
    view.contactFilled && view.addressFilled ? 'configured' : 'partial'
  const [configureBefore, configureAfter = ''] = h.configure.split('{name}')

  const isOwner = !!view.role && OWNER_ROLES.has(view.role)
  const can = useCan()
  const canEditQuickSale = can('settings.quick_sale')
  const canEditLayawayTerms = can('settings.layaway_terms')
  const canEditSalesTax = can('settings.sales_tax')
  const canImport = can('inventory.import')
  const canSetTicketNumbers = can('settings.ticket_numbers')

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{h.title}</h1>
        <p className="text-sm text-muted">
          {configureBefore}
          <span className="font-medium text-foreground">{view.tenantName}</span>
          {configureAfter}
          {view.tenantType !== 'standalone' ? (
            <span className="ml-1 rounded-full bg-background px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-muted">
              {tenantTypeLabel}
            </span>
          ) : null}
        </p>
      </header>

      <HiddenCards.Provider value={new Set(view.hiddenCards)}>
      <section className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {can('settings.automations') ? (
          <Card
            href="/settings/communications"
            card="/settings/communications"
            title={h.communications.title}
            description={h.communications.description}
            status={
              view.integrations.twilio.connected || view.integrations.resend.connected
                ? 'configured'
                : 'needs_setup'
            }
            statusDetail={(() => {
              const s = view.integrations
              const labels: string[] = []
              if (s.twilio.connected) labels.push('Twilio')
              if (s.resend.connected) labels.push('Resend')
              return labels.length ? labels.join(' · ') : h.communications.noProviders
            })()}
          />
        ) : null}

        {can('settings.view') ? (
          <Card
            href="/settings/integrations"
            card="/settings/integrations"
            title={h.integrations.title}
            description={h.integrations.description}
            status={integrationsConfigured > 0 ? 'configured' : 'needs_setup'}
            statusDetail={h.integrations.connectedCount
              .replace('{n}', String(integrationsConfigured))
              .replace('{total}', '4')}
          />
        ) : null}

        {canImport ? (
          <Card
            href="/settings/import"
            card="/settings/import"
            title={h.dataImport.title}
            description={h.dataImport.description}
            status="configured"
            statusDetail={h.dataImport.detail}
          />
        ) : null}

        {isOwner ? (
          <Card
            href="/settings/roles"
            card="/settings/roles"
            title={t.permissions.title}
            description={t.permissions.description}
            status="configured"
            statusDetail=""
          />
        ) : null}

        {isOwner ? (
          <Card
            href="/billing"
            card="/billing"
            title={h.billing.title}
            description={h.billing.description}
            status={
              view.subscription?.status === 'active' ||
              view.subscription?.status === 'trialing'
                ? 'configured'
                : 'needs_setup'
            }
            statusDetail={subscriptionDetail}
          />
        ) : null}

        <Card
          href="/inventory/spot-prices"
          card="/inventory/spot-prices"
          title={h.spotPrices.title}
          description={h.spotPrices.description}
          status="configured"
          statusDetail={h.spotPrices.detail}
        />

        {view.modules.pawn && can('settings.loan_rates') ? (
          <Card
            href="/settings/loan-rates"
            card="/settings/loan-rates"
            title={h.loanRates.title}
            description={h.loanRates.description}
            status="configured"
            statusDetail={h.loanRates.detail}
          />
        ) : null}

        {can('settings.registers') ? (
          <Card
            href="/settings/registers"
            card="/settings/registers"
            title={t.registers.settingsTitle}
            description={t.registers.settingsDescription}
            status="configured"
            statusDetail={t.registers.title}
          />
        ) : null}

        {view.modules.pawn && canSetTicketNumbers ? (
          <Card
            href="/settings/ticket-numbers"
            card="/settings/ticket-numbers"
            title={h.ticketNumbers.title}
            description={h.ticketNumbers.description}
            status="configured"
            statusDetail={h.ticketNumbers.detail}
          />
        ) : null}

        {view.modules.pawn && can('settings.pawn_categories') ? (
          <Card
            href="/settings/pawn-categories"
            card="/settings/pawn-categories"
            title={h.pawnCategories.title}
            description={h.pawnCategories.description}
            status="configured"
            statusDetail={h.pawnCategories.detail}
          />
        ) : null}

        {view.modules.repair && can('settings.repair_stages') ? (
          <Card
            href="/settings/repair-stages"
            card="/settings/repair-stages"
            title={t.settingsRepairStages.hubTitle}
            description={t.settingsRepairStages.hubDescription}
            status="configured"
            statusDetail={t.settingsRepairStages.hubDetail}
          />
        ) : null}

        {view.modules.repair && can('settings.custom_quotes') ? (
          <Card
            href="/settings/custom-quotes"
            card="/settings/custom-quotes"
            title={t.settingsCustomQuotes.hubTitle}
            description={t.settingsCustomQuotes.hubDescription}
            status="configured"
            statusDetail={t.settingsCustomQuotes.hubDetail}
          />
        ) : null}

        {view.modules.retail && can('settings.view') ? (
          <Card
            href="/settings/store"
            card="/settings/store"
            title={t.storeSettings.title}
            description={t.storeSettings.hubDescription}
            status="configured"
            statusDetail={t.storeSettings.checkout}
          />
        ) : null}

        {view.modules.retail && canEditQuickSale ? (
          <Card
            href="/settings/quick-sale"
            card="/settings/quick-sale"
            title={t.quickSale.title}
            description={t.quickSale.hubDescription}
            status="configured"
            statusDetail={t.quickSale.label}
          />
        ) : null}

        {view.modules.retail && canEditSalesTax ? (
          <Card
            href="/settings/sales-tax"
            card="/settings/sales-tax"
            title={t.salesTax.title}
            description={t.salesTax.hubDescription}
            status={view.salesTax.rate > 0 ? 'configured' : 'needs_setup'}
            statusDetail={
              view.salesTax.rate > 0
                ? t.salesTax.hubTotal.replace('{rate}', fractionToPercent(view.salesTax.rate))
                : t.salesTax.hubNone
            }
          />
        ) : null}

        {view.modules.retail && canEditLayawayTerms ? (
          <Card
            href="/settings/layaway-terms"
            card="/settings/layaway-terms"
            title={t.layawayTerms.title}
            description={t.layawayTerms.hubDescription}
            status="configured"
            statusDetail={t.layawayTerms.hubDetail}
          />
        ) : null}

        {can('settings.payment_types') ? (
          <Card
            href="/settings/payment-types"
            card="/settings/payment-types"
            title={t.paymentTypes.title}
            description={t.paymentTypes.hubDescription}
            status="configured"
            statusDetail={t.paymentTypes.hubDetail}
          />
        ) : null}

        {view.modules.retail && can('settings.card_reader') ? (
          <Card
            href="/settings/card-reader"
            card="/settings/card-reader"
            title={t.cardReader.title}
            description={t.cardReader.hubDescription}
            status={view.cardReader ? 'configured' : 'needs_setup'}
            statusDetail={
              view.cardReader
                ? t.cardReader.hubPaired.replace('{label}', view.cardReader.label ?? '')
                : t.cardReader.hubNotPaired
            }
          />
        ) : null}

        {can('settings.tags') ? (
          <Card
            href="/settings/tags"
            card="/settings/tags"
            title={t.tags.settings.hubTitle}
            description={t.tags.settings.hubDescription}
            status="configured"
            statusDetail={t.tags.settings.hubDetail}
          />
        ) : null}

        {isOwner ? (
          <Card
            href="/settings/general#void-reason"
            card="/settings/general#void-reason"
            title={t.voidReason.title}
            description={t.voidReason.hubDescription}
            status="configured"
            statusDetail={t.voidReason.hubDetail}
          />
        ) : null}

        {isOwner ? (
          <Card
            href="/settings/general"
            card="/settings/general"
            title={h.tenantInfo.title}
            description={h.tenantInfo.description}
            status={tenantInfoStatus}
            statusDetail={tenantInfoDetail}
          />
        ) : (
          <SectionCard
            card="/settings/general"
            title={h.tenantInfo.title}
            status={tenantInfoStatus}
            statusDetail={tenantInfoDetail}
          >
            <p className="mt-2 text-xs text-muted">{h.tenantInfo.readOnlyNote}</p>
            <div className="mt-2 text-[11px] text-muted">
              {h.tenantInfo.modulesLine.replace(
                '{list}',
                enabledModules.length
                  ? enabledModules.join(' · ')
                  : h.tenantInfo.noModules,
              )}
            </div>
          </SectionCard>
        )}

        {can('settings.compliance') ? (
          <Card
            href="/settings/compliance"
            card="/settings/compliance"
            title={t.jurisdiction.settings.title}
            description={t.jurisdiction.settings.cardDescription}
            status={view.legalRules.jurisdictionName ? 'configured' : 'needs_setup'}
            statusDetail={
              view.legalRules.jurisdictionName
                ? t.jurisdiction.settings.cardStatus
                    .replace('{name}', view.legalRules.jurisdictionName)
                    .replace('{grace}', String(view.legalRules.graceDays))
                    .replace('{hold}', String(view.legalRules.buyHoldDays))
                : t.jurisdiction.settings.jurisdictionNone
            }
          />
        ) : null}

        {isOwner && (
          <Card
            href="/settings/loyalty"
            card="/settings/loyalty"
            title={h.loyalty.title}
            description={h.loyalty.description}
            status={view.loyalty.enabled ? 'configured' : 'needs_setup'}
            statusDetail={
              view.loyalty.enabled ? h.loyalty.enabled : h.loyalty.disabled
            }
          />
        )}

        {isOwner && (
          <Card
            href="/settings/store-credit"
            card="/settings/store-credit"
            title={t.storeCredit.settings.title}
            description={t.storeCredit.settings.subtitle}
            status={view.storeCredit.enabled ? 'configured' : 'needs_setup'}
            statusDetail={
              view.storeCredit.enabled
                ? t.storeCredit.settings.toggle
                : t.storeCredit.disabled
            }
          />
        )}

        {can('customers.text_credit') ? (
          <Card
            href="/settings/text-credit"
            card="/settings/text-credit"
            title={t.textCredit.title}
            description={t.textCredit.hubDescription}
            status={view.textCreditCents != null && view.textCreditCents > 0 ? 'configured' : 'needs_setup'}
            statusDetail={
              view.textCreditCents == null ? t.textCredit.balanceUnknown : t.textCredit.hubBalance.replace('{amount}', moneyText(view.textCreditCents))
            }
          />
        ) : null}

        {isOwner ? (
          <Card
            href="/settings/data"
            card="/settings/data"
            title={t.dataExport.title}
            description={t.dataExport.hubDescription}
            status="configured"
            statusDetail={t.dataExport.hubDetail}
          />
        ) : null}

        {isOwner && view.phoneAgent ? (
          <Card
            href="/settings/phone-agent"
            card="/settings/phone-agent"
            title={t.phoneAgent.title}
            description={t.phoneAgent.hubDescription}
            status={view.phoneAgent.answered ? 'configured' : 'needs_setup'}
            statusDetail={view.phoneAgent.answered ? t.phoneAgent.hubAnswered : t.phoneAgent.hubNotYet}
          />
        ) : null}

        {isOwner && view.phoneSystem ? (
          <Card
            href="/settings/phone-system"
            card="/settings/phone-system"
            title={t.phoneSystem.title}
            description={t.phoneSystem.hubDescription}
            status={view.phoneSystem.connected ? 'configured' : 'needs_setup'}
            statusDetail={!view.phoneSystem.connected ? t.phoneSystem.hubNotConnected : view.phoneSystem.logging ? t.phoneSystem.hubLogging : t.phoneSystem.hubConnected}
          />
        ) : null}

        {isOwner && view.social ? (
          <Card
            href="/settings/social"
            card="/settings/social"
            title={t.social.title}
            description={t.social.hubDescription}
            status={view.social.status === 'connected' ? 'configured' : 'needs_setup'}
            statusDetail={
              view.social.status === 'connected'
                ? t.social.hubConnected.replace('{name}', view.social.username ?? '')
                : view.social.status === 'needs_reconnect'
                  ? t.social.statusNeedsReconnect
                  : t.social.hubNotConnected
            }
          />
        ) : null}

        {isOwner ? (
          <Card
            href="/settings/customer-portal"
            card="/settings/customer-portal"
            title={t.portal.settings.title}
            description={t.portal.settings.hubDescription}
            status={view.portal.link ? 'configured' : 'needs_setup'}
            statusDetail={
              view.portal.ownLive
                ? t.portal.settings.hubOwnLive
                : view.portal.link
                  ? t.portal.settings.hubReady
                  : t.portal.settings.hubNotInPlan
            }
          />
        ) : null}

        {isOwner && (
          <Card
            href="/settings/consignment"
            card="/settings/consignment"
            title={t.consignment.settings.title}
            description={t.consignment.settings.subtitle}
            status={view.consignment.enabled ? 'configured' : 'needs_setup'}
            statusDetail={
              view.consignment.enabled
                ? `${(view.consignment.defaultCommissionPct * 100).toFixed(0)}%`
                : t.consignment.disabled
            }
          />
        )}

        {view.modules.clienteling && can('clienteling.use') && can('clienteling.manage') ? (
          <Card
            href="/settings/clienteling"
            card="/settings/clienteling"
            title={t.clienteling.snippets.title}
            description={t.clienteling.snippets.hubDescription}
            status={view.clientelingSnippets > 0 ? 'configured' : 'needs_setup'}
            statusDetail={t.clienteling.snippets.hubDetail.replace('{n}', String(view.clientelingSnippets))}
          />
        ) : null}

        {view.shippingLabels && can('pos.shipping_labels_markup') ? (
          <Card
            href="/settings/shipping-labels"
            card="/settings/shipping-labels"
            title={t.shippingLabels.settings.title}
            description={t.shippingLabels.settings.hubDescription}
            status="configured"
            statusDetail={t.shippingLabels.settings.hubDetail}
          />
        ) : null}

        {can('team.commissions_rules') ? (
          <Card
            href="/settings/commissions"
            card="/settings/commissions"
            title={t.commissions.settings.title}
            description={t.commissions.settings.hubDescription}
            status={(view.commissionRates ?? 0) > 0 ? 'configured' : 'needs_setup'}
            statusDetail={t.commissions.settings.hubDetail.replace('{n}', String(view.commissionRates ?? 0))}
          />
        ) : null}

        <SectionCard
          card="#modules"
          title={h.modules.title}
          status={enabledModules.length > 0 ? 'configured' : 'needs_setup'}
          statusDetail={h.modules.enabledCount
            .replace('{n}', String(enabledModules.length))
            .replace('{total}', '3')}
        >
          <ul className="mt-2 space-y-1 text-[11px]">
            <ModuleLine
              icon={<Coins size={12} weight="bold" />}
              name={h.modules.pawn}
              enabled={view.modules.pawn}
            />
            <ModuleLine
              icon={<Wrench size={12} weight="bold" />}
              name={h.modules.repair}
              enabled={view.modules.repair}
            />
            <ModuleLine
              icon={<CashRegister size={12} weight="bold" />}
              name={h.modules.retail}
              enabled={view.modules.retail}
            />
          </ul>
          <p className="mt-2 text-[11px] text-muted">{h.modules.note}</p>
        </SectionCard>
      </section>
      </HiddenCards.Provider>
    </div>
  )
}

function Card({
  card,
  href,
  title,
  description,
  status,
  statusDetail,
}: {
  /** Its key in SETTINGS_CARDS (lib/settings/hub-cards). */
  card: string
  href: string
  title: string
  description: string
  status: CardStatus
  statusDetail: string
}) {
  if (useContext(HiddenCards).has(card)) return null
  return (
    <Link
      href={href}
      className="group flex flex-col rounded-xl border border-border bg-card p-4 transition hover:bg-background hover:text-foreground/30 hover:shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-foreground">
          <CardIcon card={card} />
        </span>
        <StatusPill status={status} />
      </div>
      <h2 className="mt-3 flex items-center justify-between gap-1 text-sm font-semibold text-foreground">
        {title}
        <ArrowRight
          size={14}
          weight="bold"
          className="text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
        />
      </h2>
      <p className="mt-1 flex-1 text-xs text-muted">{description}</p>
      <p className="mt-2 truncate text-[10px] font-mono text-foreground/70">
        {statusDetail}
      </p>
    </Link>
  )
}

function SectionCard({
  card,
  title,
  status,
  statusDetail,
  children,
}: {
  card: string
  title: string
  status: CardStatus
  statusDetail: string
  children: React.ReactNode
}) {
  if (useContext(HiddenCards).has(card)) return null
  return (
    <article className="flex flex-col rounded-xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="text-foreground">
          <CardIcon card={card} />
        </span>
        <StatusPill status={status} />
      </div>
      <h2 className="mt-3 text-sm font-semibold text-foreground">{title}</h2>
      <p className="mt-0.5 text-[10px] font-mono text-foreground/70">{statusDetail}</p>
      <div className="flex-1">{children}</div>
    </article>
  )
}

/** The card's icon, shared with Admin > Settings page cards. */
function CardIcon({ card }: { card: string }) {
  const I = SETTINGS_CARD_ICON[card] ?? Wrench
  return <I size={20} weight="regular" />
}

function StatusPill({ status }: { status: CardStatus }) {
  const { t } = useI18n()
  const labels = t.settingsHub.status
  if (status === 'configured') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-success">
        <CheckCircle size={10} weight="bold" />
        {labels.configured}
      </span>
    )
  }
  if (status === 'partial') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warning">
        <Clock size={10} weight="bold" />
        {labels.partial}
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted">
      <WarningCircle size={10} weight="bold" />
      {labels.needsSetup}
    </span>
  )
}

function ModuleLine({
  icon,
  name,
  enabled,
}: {
  icon: React.ReactNode
  name: string
  enabled: boolean
}) {
  const { t } = useI18n()
  return (
    <li
      className={`flex items-center gap-1.5 ${enabled ? 'text-foreground' : 'text-muted/60'}`}
    >
      <span className={enabled ? 'text-success' : 'text-muted/40'}>{icon}</span>
      <span>{name}</span>
      <span className="ml-auto font-mono">
        {enabled ? t.settingsHub.modules.on : t.settingsHub.modules.off}
      </span>
    </li>
  )
}

