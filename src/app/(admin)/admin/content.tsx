'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import {
  AddressBook,
  Binoculars,
  Buildings,
  CurrencyDollar,
  Megaphone,
  Pulse,
  Warning,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney, formatNumber, shortDate, shortDateTime } from '@/lib/format/money'
import { crmSummary, type CrmLite, type RevenueSummary } from '@/lib/admin/dashboard'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

export type DashboardData = {
  shops: {
    active: number
    inactive: number
    new30: number
    byType: { standalone: number; shop: number; chain_hq: number }
    modules: { pawn: number; repair: number; retail: number; firearms: number }
    recent: Array<{ id: string; name: string; created_at: string; is_active: boolean; status: string | null }>
  }
  revenue: RevenueSummary
  crm: CrmLite[]
  sunbiz: { newWeek: number; lastFileAt: string | null }
  activity: { loans: number; sales: number; repairs: number; messages: number; audits: number }
  content: {
    liveAnnouncements: number
    activeLandingPages: number
    contactEmail: string
    legalUpdatedAt: string | null
  }
}

/** The viewer's calendar date and the instant it ends. */
function viewerToday(): { today: string; endIso: string } {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999)
  return { today: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, endIso: end.toISOString() }
}

export default function AdminDashboardContent({ data }: { data: DashboardData }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const d = t.adminDash
  // Read the clock once, when the page mounts (the viewer's own day).
  const [day] = useState(viewerToday)
  const crm = crmSummary(data.crm, day.today, day.endIso)
  const r = data.revenue
  const cents = (c: number) => formatMoney(c / 100)
  const subLabel = (s: string | null) =>
    s ? (d.subStatus[s as keyof typeof d.subStatus] ?? s) : d.noSub

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{d.title}</h1>
        <p className="mt-1 text-sm text-muted">{d.subtitle}</p>
      </header>

      {/* Headline cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          href="/admin/tenants"
          icon={<Buildings size={20} />}
          label={d.shopsActive}
          value={formatNumber(data.shops.active)}
          sub={[d.shopsInactive.replace('{n}', String(data.shops.inactive)), `${d.newShops30}: ${data.shops.new30}`]}
        />
        <Stat
          href="/admin/billing"
          icon={<CurrencyDollar size={20} />}
          label={d.mrr}
          value={r.mrrCents > 0 ? cents(r.mrrCents) : '$0'}
          sub={[
            r.mrrCents > 0 ? d.arr.replace('{amount}', cents(r.mrrCents * 12)) : d.mrrNone,
            ...(r.addonUnavailable ? [d.addonUnavailable] : []),
            ...(r.addonMrrCents > 0 ? [d.addonMrr.replace('{amount}', cents(r.addonMrrCents))] : []),
            ...(r.addonTrialCents > 0 ? [d.addonTrial.replace('{amount}', cents(r.addonTrialCents))] : []),
            ...(r.trialing > 0
              ? [d.trialPipeline.replace('{amount}', cents(r.trialCents)).replace('{n}', String(r.trialing))]
              : []),
          ]}
        />
        <Stat
          href="/admin/crm"
          icon={<AddressBook size={20} />}
          label={d.crmOpen}
          value={formatNumber(crm.open)}
          sub={[
            d.crmPipeline.replace('{amount}', formatMoney(crm.pipeline)),
            `${d.crmWonMonth}: ${d.crmWonAmount.replace('{n}', String(crm.wonCount)).replace('{amount}', formatMoney(crm.wonAmount))}`,
          ]}
          alert={crm.due > 0 ? `${d.crmDue}: ${crm.due}` : null}
        />
        <Stat
          href="/admin/leads"
          icon={<Binoculars size={20} />}
          label={d.sunbizNew}
          value={formatNumber(data.sunbiz.newWeek)}
          sub={[
            data.sunbiz.lastFileAt
              ? d.sunbizLastSync.replace('{date}', shortDateTime(data.sunbiz.lastFileAt, timeZone))
              : d.sunbizNever,
          ]}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Subscriptions */}
        <Panel title={t.adminNav.billing} href="/admin/billing" more={d.viewAll}>
          <Rows
            rows={[
              [d.subsActive, r.active],
              [d.subsTrialing, r.trialing],
              [d.trialsEnding, r.trialsEndingSoon, r.trialsEndingSoon > 0 ? 'warning' : undefined],
              [d.subsPastDue, r.pastDue, r.pastDue > 0 ? 'danger' : undefined],
            ]}
          />
        </Panel>

        {/* Activity */}
        <Panel title={d.activity} icon={<Pulse size={16} />}>
          <Rows
            rows={[
              [d.loans, data.activity.loans],
              [d.sales, data.activity.sales],
              [d.repairs, data.activity.repairs],
              [d.messages, data.activity.messages],
              [d.auditEvents, data.activity.audits],
            ]}
          />
        </Panel>

        {/* Content */}
        <Panel title={d.content} icon={<Megaphone size={16} />}>
          <ul className="space-y-2 text-sm">
            <li className="flex justify-between">
              <Link href="/admin/announcements" className="text-blue hover:underline">{d.liveAnnouncements}</Link>
              <span className="font-mono">{data.content.liveAnnouncements}</span>
            </li>
            <li className="flex justify-between">
              <Link href="/admin/landing-pages" className="text-blue hover:underline">{d.activeLandingPages}</Link>
              <span className="font-mono">{data.content.activeLandingPages}</span>
            </li>
            {!data.content.contactEmail ? (
              <li>
                <Link href="/admin/contact" className="inline-flex items-center gap-1 text-warning hover:underline">
                  <Warning size={14} /> {d.contactMissing}
                </Link>
              </li>
            ) : null}
            <li>
              <Link href="/admin/legal-pages" className="text-text-secondary hover:underline">
                {data.content.legalUpdatedAt
                  ? d.legalUpdated.replace('{date}', shortDate(data.content.legalUpdatedAt, timeZone))
                  : d.legalDefault}
              </Link>
            </li>
          </ul>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Newest shops */}
        <div className="lg:col-span-2">
          <Panel title={d.recentShops} href="/admin/tenants" more={d.viewAll}>
            {data.shops.recent.length === 0 ? (
              <p className="text-sm text-muted">{d.noShops}</p>
            ) : (
              <ul className="divide-y divide-border">
                {data.shops.recent.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <Link href="/admin/tenants" className={`truncate font-semibold hover:underline ${s.is_active ? 'text-foreground' : 'text-muted line-through'}`}>
                      {s.name}
                    </Link>
                    <span className="flex shrink-0 items-center gap-3 text-xs text-muted">
                      <span className="rounded-md bg-background px-2 py-0.5 font-semibold">{subLabel(s.status)}</span>
                      <span className="font-mono">{shortDate(s.created_at, timeZone)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        {/* Modules + types */}
        <Panel title={d.modules}>
          <Rows
            rows={[
              [d.modPawn, data.shops.modules.pawn],
              [d.modRepair, data.shops.modules.repair],
              [d.modRetail, data.shops.modules.retail],
              [d.modFirearms, data.shops.modules.firearms],
            ]}
          />
          <div className="mt-4 border-t border-border pt-3 text-xs font-bold uppercase tracking-wide text-muted">{d.types}</div>
          <Rows
            rows={[
              [d.typeStandalone, data.shops.byType.standalone],
              [d.typeShop, data.shops.byType.shop],
              [d.typeChain, data.shops.byType.chain_hq],
            ]}
          />
        </Panel>
      </div>
    </div>
  )
}

function Stat({
  href,
  icon,
  label,
  value,
  sub,
  alert,
}: {
  href: string
  icon: ReactNode
  label: string
  value: string
  sub: string[]
  alert?: string | null
}) {
  return (
    <Link
      href={href}
      className="block rounded-xl border border-border bg-card p-4 transition-all hover:-translate-y-1 hover:shadow-lg"
    >
      <div className="flex items-center gap-2 text-sm font-semibold text-text-secondary">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy/5 text-navy">{icon}</span>
        {label}
      </div>
      <div className="mt-3 font-mono text-2xl font-bold text-foreground">{value}</div>
      {sub.map((s) => (
        <div key={s} className="mt-1 text-xs text-muted">{s}</div>
      ))}
      {alert ? <div className="mt-2 text-xs font-semibold text-warning">{alert}</div> : null}
    </Link>
  )
}

function Panel({
  title,
  icon,
  href,
  more,
  children,
}: {
  title: string
  icon?: ReactNode
  href?: string
  more?: string
  children: ReactNode
}) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
          {icon}
          {title}
        </h2>
        {href && more ? (
          <Link href={href} className="text-xs text-blue hover:underline">{more}</Link>
        ) : null}
      </div>
      {children}
    </section>
  )
}

function Rows({ rows }: { rows: Array<[string, number, ('warning' | 'danger')?]> }) {
  return (
    <ul className="space-y-1.5 text-sm">
      {rows.map(([label, n, tone]) => (
        <li key={label} className="flex justify-between">
          <span className="text-text-secondary">{label}</span>
          <span className={`font-mono ${tone === 'danger' ? 'font-bold text-danger' : tone === 'warning' ? 'font-bold text-warning' : 'text-foreground'}`}>
            {formatNumber(n)}
          </span>
        </li>
      ))}
    </ul>
  )
}
