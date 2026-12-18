'use client'

import { CancelCountdownBanner } from '@/components/billing/CancelCountdownBanner'
import type { CancelCountdown } from '@/lib/saas/cancel-countdown'
import { useState } from 'react'
import Link from 'next/link'
import { MetalCalculator } from '@/components/dashboard/MetalCalculator'
import { useLiveMetals } from '@/components/dashboard/useLiveMetals'
import type { MetalsStripData } from '@/lib/spot-prices/strip'
import {
  Users,
  Package,
  Prohibit,
  Lock,
  CaretRight,
  Coins,
  Calendar,
  Clock,
  Wrench,
  CheckCircle,
  HandCoins,
  ShoppingBag,
  Scales,
  TrendDown,
  TrendUp,
  Warning,
  QrCode,
  ArrowSquareOut,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDateTime } from '@/lib/format/money'
import { shopDate } from '@/lib/format/datetime'
import type { PledgeAlert } from '@/lib/counts/server'
import { PledgeAlertBanner } from '@/components/counts/PledgeAlertBanner'
import type { MetalType } from '@/types/database-aliases'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { flyerHref } from '@/lib/store/flyer'
import { PhoneQrCard } from '@/components/layout/PhoneQrCard'


export type TodayCard = {
  repairsPromised: number
  pickupsReady: number
  loansDueToday: number
}

export type DueSoonRow = {
  id: string
  ticket_number: string
  customer_name: string
  due_date: string
  days: number
  payoff: number
}

export type ActivityRow = {
  id: string
  kind: 'sale' | 'loan' | 'pay' | 'redeem'
  title: string
  subtitle: string | null
  amount: number | null
  occurredAt: string
  href: string
  eventType?: string
}

type Money = {
  todaySalesCount: number
  todayRevenue: number
  onLoanNow: number
  interestDue7: number
  dueThisWeekCount: number
  overdueAtRisk: number
  overdueLoanCount: number
}

type Attention = {
  dueThisWeekCount: number
  overdueLoanCount: number
  heldCount: number
  readyForPickupCount: number
  repairsNeedPartsCount: number
}

type Library = {
  customerCount: number
  inventoryCount: number
  bannedCount: number
}

export default function DashboardContent({
  cancelCountdown,
  hasPawn,
  hasRepair,
  hasRetail,
  today,
  money,
  attention,
  loansDueSoon,
  activity,
  library,
  activeLoanCount,
  metalsStrip,
  payRates,
  todayCard,
  pledgeAlert,
  onlineOrdersWaiting,
  followupsDue,
  onlineStoreSlug,
}: {
  /** The store cancelled its Sol subscription: the days left (owner / chain admin only). */
  cancelCountdown?: CancelCountdown | null
  hasPawn: boolean
  hasRepair: boolean
  hasRetail: boolean
  today: string
  money: Money
  attention: Attention
  loansDueSoon: DueSoonRow[]
  activity: ActivityRow[]
  library: Library
  activeLoanCount: number
  metalsStrip: MetalsStripData
  /** Buying rates for the calculator popup (spot_price_overrides by spotKey). */
  payRates: Record<string, number>
  todayCard: TodayCard
  pledgeAlert: PledgeAlert | null
  onlineOrdersWaiting: number
  /** Sales CRM: my follow-ups due today or overdue. */
  followupsDue: number
  /** The online store's slug when it is public and the person holds pos.sell: the QR flyer + public store buttons. */
  onlineStoreSlug: string | null
}) {
  const { t, lang } = useI18n()
  const d = t.dashboard
  const timeZone = useShopTimeZone()

  const anyQuickAction = hasRetail || hasPawn || hasRepair

  return (
    <div className="space-y-2">
      {cancelCountdown ? <CancelCountdownBanner countdown={cancelCountdown} /> : null}
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="font-display text-2xl font-bold text-navy">{d.title}</h1>
          <span className="text-sm font-semibold text-muted">
            {formatDateLong(today, lang === 'es' ? 'es-US' : 'en-US')}
          </span>
        </div>
        {onlineStoreSlug ? <OnlineStoreButtons slug={onlineStoreSlug} /> : null}
      </div>

      {pledgeAlert ? <PledgeAlertBanner alert={pledgeAlert} /> : null}
      {onlineOrdersWaiting > 0 ? (
        <Link
          href="/pos/online-orders"
          className="flex items-center gap-3 rounded-xl border border-info/30 bg-info/5 px-4 py-3 text-sm text-info hover:bg-info/10"
        >
          <span className="flex-1">{t.onlineOrders.alert.replace('{n}', String(onlineOrdersWaiting))}</span>
          <span className="font-semibold">{t.onlineOrders.open} →</span>
        </Link>
      ) : null}
      {followupsDue > 0 ? (
        <Link
          href="/clienteling"
          className="flex items-center gap-3 rounded-xl border border-info/30 bg-info/5 px-4 py-3 text-sm text-info hover:bg-info/10"
        >
          <span className="flex-1">{t.clienteling.myDay.dashboard.replace('{n}', String(followupsDue))}</span>
          <span className="font-semibold">{t.clienteling.myDay.open} →</span>
        </Link>
      ) : null}

      {/* Wide screens: main column + a right rail with Live metals. Narrow
          screens: one column, metals first (the aside comes first in the DOM). */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <aside className="xl:sticky xl:top-4 xl:order-2 xl:pt-4">
          {/* Live metals (brief Phase 4.4) */}
          <MetalsStrip initial={metalsStrip} payRates={payRates} />
          {/* A phone opens a page of Sol by scanning (Eddy, 2026-12-19). */}
          {hasRepair ? (
            <div className="mt-3">
              <PhoneQrCard
                storageKey="dashboard"
                links={[{ key: 'repair-quick', label: t.phoneQr.linkRepairQuick, path: '/repair/quick' }]}
              />
            </div>
          ) : null}
        </aside>
        <div className="min-w-0 space-y-2 xl:order-1">

      {/* Quick actions */}
      {anyQuickAction ? (
        <div className="grid grid-cols-1 gap-3.5 pt-4 sm:grid-cols-3">
          {hasRetail ? (
            <QuickAction
              accent="success"
              icon={<ShoppingBag size={22} weight="regular" />}
              title={d.qaNewSale}
              sub={d.qaNewSaleSub}
              href="/pos/sales/new"
            />
          ) : null}
          {hasPawn ? (
            <QuickAction
              accent="gold"
              icon={<Coins size={22} weight="regular" />}
              title={d.qaNewLoan}
              sub={d.qaNewLoanSub}
              href="/pawn/new"
            />
          ) : null}
          {hasRepair ? (
            <QuickAction
              accent="blue"
              icon={<Wrench size={22} weight="regular" />}
              title={d.qaNewRepair}
              sub={d.qaNewRepairSub}
              href="/repair/new"
            />
          ) : null}
        </div>
      ) : null}

      {/* Money KPIs */}
      <SectionLabel>{d.sectionMoney}</SectionLabel>
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-5">
        <TodayTile card={todayCard} hasPawn={hasPawn} hasRepair={hasRepair} />
        {hasRetail ? (
          <Kpi
            accent="bg-success"
            label={d.kpiTodaySales}
            value={fmtMoney(money.todayRevenue)}
            sub={d.kpiTodaySalesSub.replace('{n}', String(money.todaySalesCount))}
          />
        ) : null}
        {hasPawn ? (
          <>
            <Kpi
              accent="bg-navy"
              label={d.kpiOnLoan}
              value={fmtMoney(money.onLoanNow)}
              sub={d.kpiOnLoanSub.replace('{n}', String(activeLoanCount))}
            />
            <Kpi
              accent="bg-warning"
              label={d.kpiInterestDue}
              value={fmtMoney(money.interestDue7)}
              sub={d.kpiInterestDueSub.replace(
                '{n}',
                String(money.dueThisWeekCount),
              )}
            />
            <Kpi
              accent="bg-danger"
              label={d.kpiOverdue}
              value={fmtMoney(money.overdueAtRisk)}
              valueClass="text-danger"
              sub={d.kpiOverdueSub.replace('{n}', String(money.overdueLoanCount))}
            />
          </>
        ) : null}
      </div>

      {/* Needs attention */}
      <SectionLabel>{d.sectionAttention}</SectionLabel>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {hasPawn ? (
          <Attn
            n={attention.dueThisWeekCount}
            label={d.attnDueWeek}
            icon={<Calendar size={16} weight="bold" />}
            tone="amber"
            href="/pawn?status=active&due=dueSoon7"
          />
        ) : null}
        {hasPawn ? (
          <Attn
            n={attention.overdueLoanCount}
            label={d.attnOverdue}
            icon={<Clock size={16} weight="bold" />}
            tone="red"
            href="/pawn?status=active&due=overdue"
          />
        ) : null}
        <Attn
          n={attention.heldCount}
          label={d.attnHold}
          icon={<Lock size={16} weight="bold" />}
          tone="navy"
          href="/inventory?status=held"
        />
        {hasRepair ? (
          <Attn
            n={attention.readyForPickupCount}
            label={d.attnReady}
            icon={<CheckCircle size={16} weight="bold" />}
            tone="green"
            href="/repair?status=ready"
          />
        ) : null}
        {hasRepair ? (
          <Attn
            n={attention.repairsNeedPartsCount}
            label={d.attnNeedParts}
            icon={<Wrench size={16} weight="bold" />}
            tone="amber"
            href="/repair?status=needs_parts"
          />
        ) : null}
      </div>

      {/* Lower two-column */}
      <div className="grid grid-cols-1 gap-4 pt-5 lg:grid-cols-2">
        {hasPawn ? (
          <Panel title={d.panelDueSoon} seeAllHref="/pawn" seeAllLabel={d.seeAll}>
            {loansDueSoon.length === 0 ? (
              <Empty>{d.emptyDueSoon}</Empty>
            ) : (
              loansDueSoon.map((l) => (
                <Link
                  key={l.id}
                  href={`/pawn/${l.id}`}
                  className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0 hover:bg-background"
                >
                  <span className="w-20 shrink-0 font-mono text-xs font-bold text-navy">
                    {l.ticket_number}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-foreground">
                      {l.customer_name}
                    </div>
                    <div className={`text-[11px] font-bold ${relTone(l.days)}`}>
                      {relLabel(l.days, d)}
                    </div>
                  </div>
                  <span className="font-mono text-sm font-bold tabular-nums text-foreground">
                    {fmtMoney(l.payoff)}
                  </span>
                </Link>
              ))
            )}
          </Panel>
        ) : null}

        <Panel
          title={d.panelActivity}
          seeAllHref="/reports"
          seeAllLabel={d.seeAll}
        >
          {activity.length === 0 ? (
            <Empty>{d.emptyActivity}</Empty>
          ) : (
            activity.map((a) => (
              <Link
                key={a.id}
                href={a.href}
                className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0 hover:bg-background"
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${activityChip(a.kind)}`}
                >
                  {activityIcon(a.kind)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-foreground">
                    {activityTitle(a, d)}
                  </div>
                  {a.subtitle ? (
                    <div className="truncate text-[11.5px] font-semibold text-muted">
                      {a.subtitle}
                    </div>
                  ) : null}
                </div>
                {a.amount != null ? (
                  <span className="font-mono text-sm font-bold tabular-nums text-foreground">
                    {fmtMoney(a.amount)}
                  </span>
                ) : null}
                {/* "42s" counts from NOW, which is a few seconds later in
                    the browser than on the server: the only text allowed to
                    differ at hydration (React #418). */}
                <span suppressHydrationWarning className="w-14 shrink-0 text-right text-[11px] font-semibold text-muted">
                  {relativeTime(a.occurredAt, timeZone)}
                </span>
              </Link>
            ))
          )}
        </Panel>
      </div>

      {/* Library */}
      <SectionLabel>{d.sectionLibrary}</SectionLabel>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <LibCard
          n={library.customerCount}
          label={d.libCustomers}
          icon={<Users size={18} weight="regular" />}
          href="/customers"
        />
        <LibCard
          n={library.inventoryCount}
          label={d.libInventory}
          icon={<Package size={18} weight="regular" />}
          href="/inventory?status=available"
        />
        <LibCard
          n={library.bannedCount}
          label={d.libBanned}
          icon={<Prohibit size={18} weight="regular" />}
          href="/customers?banned=1"
        />
      </div>
        </div>
      </div>
    </div>
  )
}

// ── Pieces ──────────────────────────────────────────────────────────────────

/**
 * Four tiles: gold / silver / platinum / palladium per gram with the 24h
 * move and the time of the last fetch. Goes red when the feed is stale
 * (same 24h rule as the buy / sell counters) so a clerk sees it before
 * quoting anything.
 */
function MetalsStrip({ initial, payRates }: { initial: MetalsStripData; payRates: Record<string, number> }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const d = t.dashboard
  const [calcMetal, setCalcMetal] = useState<MetalType | null>(null)
  const { metals, stale, newestFetchedAt: updatedAt, displayPct } = useLiveMetals(initial)
  return (
    <div
      className={`mt-3 block rounded-xl border p-3 xl:mt-0 ${
        stale ? 'border-danger/40 bg-danger/5' : 'border-border bg-card'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-muted">
          {stale ? <Warning size={14} weight="bold" className="text-danger" /> : <Scales size={14} weight="bold" />}
          {d.metalsTitle}
          {displayPct !== 1 ? (
            <span className="rounded-md bg-gold/15 px-1.5 py-0.5 font-mono text-[10px] text-foreground">
              {d.metalsAtPct.replace('{pct}', String(Math.round(displayPct * 10000) / 100))}
            </span>
          ) : null}
        </span>
        <span className="inline-flex items-center gap-3">
          <span className={`text-[11px] font-semibold ${stale ? 'text-danger' : 'text-muted'}`}>
            {updatedAt
              ? (stale ? d.metalsStale : d.metalsUpdated).replace('{when}', shortDateTime(updatedAt, timeZone))
              : d.metalsNoData}
          </span>
          <Link href="/inventory/spot-prices" className="text-[11px] font-semibold text-blue hover:text-blue-2">
            {d.metalsOpenSpot}
          </Link>
        </span>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-1">
        {metals.map((m) => (
          <button
            type="button"
            key={`${m.metal}::${m.purity}`}
            onClick={() => setCalcMetal(m.metal)}
            title={d.calc.open}
            className="rounded-lg bg-background/60 px-3 py-2 text-left transition-all hover:-translate-y-0.5 hover:shadow-lg focus-visible:outline-3 focus-visible:outline-blue"
          >
            <div className="text-[10px] font-bold uppercase tracking-wide text-muted">
              {t.spotPrices.metals[m.metal] ?? m.metal}
              <span className="ml-1 font-normal normal-case">{t.spotPrices.purities[m.purity] ?? m.purity}</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className={`font-mono text-lg font-bold tabular-nums ${stale ? 'text-danger' : 'text-foreground'}`}>
                {m.perOz == null ? '—' : fmtMoney(m.perOz)}
                <span className="ml-1 text-[10px] font-normal text-muted">{d.metalsPerOz}</span>
              </span>
              {m.changePct != null ? (
                <span
                  className={`inline-flex items-center gap-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                    m.changePct > 0 ? 'text-success' : m.changePct < 0 ? 'text-danger' : 'text-muted'
                  }`}
                >
                  {m.changePct > 0 ? <TrendUp size={11} weight="bold" /> : m.changePct < 0 ? <TrendDown size={11} weight="bold" /> : null}
                  {m.changePct > 0 ? '+' : ''}
                  {m.changePct}%
                </span>
              ) : null}
            </div>
            {displayPct !== 1 && m.spotOz != null ? (
              <div className="font-mono text-[11px] tabular-nums text-muted">
                {d.metalsSpotLine.replace('{price}', fmtMoney(m.spotOz))}
              </div>
            ) : null}
          </button>
        ))}
      </div>
      {calcMetal ? (
        <MetalCalculator
          metals={metals}
          initialMetal={calcMetal}
          payRates={payRates}
          updatedAt={updatedAt}
          onClose={() => setCalcMetal(null)}
        />
      ) : null}
    </div>
  )
}

/** "Today" — what has to happen before the doors close. */
function TodayTile({ card, hasPawn, hasRepair }: { card: TodayCard; hasPawn: boolean; hasRepair: boolean }) {
  const { t } = useI18n()
  const d = t.dashboard
  const lines: Array<{ n: number; label: string; href: string }> = []
  if (hasRepair) {
    // The list pages filter by window, not by day: "due in 7" is the
    // closest view that contains today's promises / maturities.
    lines.push({ n: card.repairsPromised, label: d.todayRepairsPromised, href: '/repair?due=dueSoon7' })
    lines.push({ n: card.pickupsReady, label: d.todayPickupsReady, href: '/repair?status=ready' })
  }
  if (hasPawn) {
    lines.push({ n: card.loansDueToday, label: d.todayLoansDue, href: '/pawn?status=active&due=dueSoon7' })
  }
  if (lines.length === 0) return null
  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-card p-4 shadow-sm">
      <span className="absolute inset-y-0 left-0 w-1 bg-gold" />
      <div className="text-[11px] font-bold uppercase tracking-wide text-muted">{d.todayTitle}</div>
      <ul className="mt-1.5 space-y-1">
        {lines.map((l) => (
          <li key={l.label}>
            <Link href={l.href} className="flex items-baseline justify-between gap-2 text-xs font-semibold text-muted hover:text-foreground">
              <span>{l.label}</span>
              <span className={`font-mono text-base font-bold tabular-nums ${l.n > 0 ? 'text-foreground' : 'text-muted'}`}>
                {l.n}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The free online store: print its QR flyer (portrait / landscape) or open it (Eddy, 2026-12-16). */
function OnlineStoreButtons({ slug }: { slug: string }) {
  const { t } = useI18n()
  const f = t.storeFlyer
  const secondary =
    'inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground transition-all hover:-translate-y-0.5 hover:shadow-lg'
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        href={flyerHref('portrait')}
        className="inline-flex items-center gap-2 rounded-xl bg-gold px-3 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg"
      >
        <QrCode size={16} weight="bold" /> {f.printFlyer}
      </Link>
      <Link href={flyerHref('landscape')} className={secondary}>
        <QrCode size={16} /> {f.flyerLandscape}
      </Link>
      <a href={`/s/${encodeURIComponent(slug)}/catalog`} target="_blank" rel="noopener noreferrer" className={secondary}>
        {f.viewStore} <ArrowSquareOut size={16} />
      </a>
    </div>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="pb-1 pt-5 text-[11px] font-bold uppercase tracking-[0.08em] text-muted">
      {children}
    </div>
  )
}

function QuickAction({
  accent,
  icon,
  title,
  sub,
  href,
}: {
  accent: 'success' | 'gold' | 'blue'
  icon: React.ReactNode
  title: string
  sub: string
  href: string
}) {
  const bar =
    accent === 'success'
      ? 'before:bg-success'
      : accent === 'gold'
      ? 'before:bg-gold'
      : 'before:bg-blue'
  const chip =
    accent === 'success'
      ? 'bg-success/10 text-success'
      : accent === 'gold'
      ? 'bg-gold/15 text-gold'
      : 'bg-blue/10 text-blue'
  return (
    <Link
      href={href}
      className={`group relative flex items-center gap-3.5 overflow-hidden rounded-xl border border-border bg-card p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg before:absolute before:inset-y-0 before:left-0 before:w-1 ${bar}`}
    >
      <span
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${chip}`}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <div className="text-base font-bold text-foreground">{title}</div>
        <div className="text-xs font-semibold text-muted">{sub}</div>
      </div>
      <CaretRight
        size={18}
        weight="bold"
        className="ml-auto text-border transition-colors group-hover:text-foreground"
      />
    </Link>
  )
}

function Kpi({
  accent,
  label,
  value,
  valueClass,
  sub,
}: {
  accent: string
  label: string
  value: string
  valueClass?: string
  sub: string
}) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-card p-4 shadow-sm">
      <span className={`absolute inset-y-0 left-0 w-1 ${accent}`} />
      <div className="text-[11px] font-bold uppercase tracking-wide text-muted">
        {label}
      </div>
      <div
        className={`mt-1.5 font-mono text-2xl font-bold tracking-tight ${valueClass ?? 'text-foreground'}`}
      >
        {value}
      </div>
      <div className="mt-0.5 text-xs font-semibold text-muted">{sub}</div>
    </div>
  )
}

function Attn({
  n,
  label,
  icon,
  tone,
  href,
}: {
  n: number
  label: string
  icon: React.ReactNode
  tone: 'red' | 'amber' | 'green' | 'navy'
  href: string
}) {
  const zero = n === 0
  const palette: Record<
    'red' | 'amber' | 'green' | 'navy',
    { box: string; num: string; chip: string }
  > = {
    red: {
      box: 'border-danger/30 bg-danger/5',
      num: 'text-danger',
      chip: 'bg-danger/10 text-danger',
    },
    amber: {
      box: 'border-warning/30 bg-warning/5',
      num: 'text-warning',
      chip: 'bg-warning/10 text-warning',
    },
    green: {
      box: 'border-success/30 bg-success/5',
      num: 'text-success',
      chip: 'bg-success/10 text-success',
    },
    navy: {
      box: 'border-border bg-card',
      num: 'text-navy',
      chip: 'bg-navy/5 text-navy',
    },
  }
  const p = palette[tone]
  return (
    <Link
      href={href}
      className={`rounded-xl border p-4 transition-all hover:-translate-y-0.5 hover:shadow-sm ${
        zero ? 'border-border bg-card opacity-60' : p.box
      }`}
    >
      <div className="flex items-center justify-between">
        <span
          className={`text-2xl font-bold tabular-nums ${zero ? 'text-muted' : p.num}`}
        >
          {n}
        </span>
        <span
          className={`flex h-7 w-7 items-center justify-center rounded-lg ${
            zero ? 'bg-background text-muted' : p.chip
          }`}
        >
          {icon}
        </span>
      </div>
      <div className="mt-2 text-xs font-bold text-muted">{label}</div>
    </Link>
  )
}

function Panel({
  title,
  seeAllHref,
  seeAllLabel,
  children,
}: {
  title: string
  seeAllHref: string
  seeAllLabel: string
  children: React.ReactNode
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <header className="flex items-center justify-between border-b border-border px-4 py-3.5">
        <h3 className="text-sm font-bold text-foreground">{title}</h3>
        <Link
          href={seeAllHref}
          className="text-xs font-bold text-gold hover:underline"
        >
          {seeAllLabel} →
        </Link>
      </header>
      {children}
    </section>
  )
}

function LibCard({
  n,
  label,
  icon,
  href,
}: {
  n: number
  label: string
  icon: React.ReactNode
  href: string
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-3 rounded-xl border border-border bg-card p-3.5 transition-all hover:-translate-y-0.5 hover:shadow-sm"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-background text-muted">
        {icon}
      </span>
      <div>
        <div className="text-lg font-bold tabular-nums text-foreground">{n}</div>
        <div className="text-xs font-semibold text-muted">{label}</div>
      </div>
    </Link>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-4 py-8 text-center text-sm text-muted">{children}</div>
}

// ── Helpers ─────────────────────────────────────────────────────────────────

type Dict = ReturnType<typeof useI18n>['t']['dashboard']

function activityChip(kind: ActivityRow['kind']): string {
  switch (kind) {
    case 'sale':
      return 'bg-success/10 text-success'
    case 'loan':
      return 'bg-gold/15 text-gold'
    case 'pay':
      return 'bg-blue/10 text-blue'
    case 'redeem':
      return 'bg-background text-muted'
  }
}

function activityIcon(kind: ActivityRow['kind']): React.ReactNode {
  switch (kind) {
    case 'sale':
      return <ShoppingBag size={16} weight="bold" />
    case 'loan':
      return <Coins size={16} weight="bold" />
    case 'pay':
      return <HandCoins size={16} weight="bold" />
    case 'redeem':
      return <CheckCircle size={16} weight="bold" />
  }
}

function activityTitle(a: ActivityRow, d: Dict): string {
  if (a.kind === 'sale') return `${d.actSale} · ${a.title}`
  const prefix =
    a.eventType === 'redemption'
      ? d.actRedemption
      : a.eventType === 'issued'
      ? d.actNewLoan
      : a.eventType === 'extension'
      ? d.actExtension
      : d.actPayment
  return `${prefix} · ${a.title}`
}

function relTone(days: number): string {
  if (days < 0) return 'text-danger'
  if (days <= 7) return 'text-warning'
  return 'text-muted'
}

function relLabel(days: number, d: Dict): string {
  if (days < 0) return d.relOverdue.replace('{n}', String(Math.abs(days)))
  if (days === 0) return d.relDueToday
  return d.relDueIn.replace('{n}', String(days))
}

function fmtMoney(v: number): string {
  if (!isFinite(v)) return '—'
  return v.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  })
}

function formatDateLong(isoDate: string, locale: string): string {
  // Noon UTC of the shop's day, printed in UTC: the same calendar day on the
  // server and in the browser, whatever their clocks.
  const dt = new Date(`${isoDate}T12:00:00Z`)
  if (isNaN(dt.getTime())) return ''
  return dt.toLocaleDateString(locale, {
    timeZone: 'UTC',
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

function relativeTime(iso: string, timeZone: string): string {
  const ts = new Date(iso).getTime()
  if (!isFinite(ts)) return ''
  const seconds = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  const dd = Math.floor(h / 24)
  if (dd < 7) return `${dd}d`
  return shopDate(iso, timeZone)
}
