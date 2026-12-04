'use client'

import Link from 'next/link'
import { CaretLeft, CaretRight, CreditCard } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { DateRangePicker } from '@/components/reports/DateRangePicker'
import { ReportTable, type ReportColumn } from '@/components/reports/ReportTable'
import { formatMoney, shortDate } from '@/lib/format/money'
import { shopDateTime } from '@/lib/pos/receipt-thermal'
import {
  centsToDollars,
  type BalanceSummary,
  type DepositDayRow,
  type Page,
  type SolPawnLink,
  type TxnFilter,
  type TxnRow,
  type MoneyTotals,
  type PendingDay,
  feePercent,
} from '@/lib/stripe/financials'
import { SolPawnCell, StatusPill, TxnKindLabel, cardText } from './parts'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

export type StripeFinancialsState =
  | { kind: 'unavailable'; reason: 'not_connected' | 'platform' }
  | { kind: 'error'; message: string }
  | {
      kind: 'ready'
      account: 'own' | 'connect'
      timezone: string
      tab: 'deposits' | 'transactions'
      filter: TxnFilter
      from: string
      to: string
      after: string | null
      balance: BalanceSummary
      deposits: Page<DepositDayRow> | null
      txns: Page<TxnRow> | null
      links: Record<string, SolPawnLink>
      /** Deposits tab: money not deposited yet, by day. */
      pending: PendingDay[]
      /** Transactions tab: the whole range's totals. */
      totals: (MoneyTotals & { truncated: boolean }) | null
    }

const money = (cents: number) => formatMoney(centsToDollars(cents))

export default function StripeFinancialsContent({ state }: { state: StripeFinancialsState }) {
  const { t } = useI18n()
  const r = t.reports.stripe

  return (
    <div className="space-y-5">
      <div>
        <Link href="/reports" className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground">
          <CaretLeft size={14} weight="regular" />
          {t.reports.title}
        </Link>
        <div className="mt-1 flex items-center gap-2">
          <CreditCard size={26} weight="regular" className="text-gold" />
          <h1 className="font-display text-2xl font-bold text-foreground">{t.reports.landing.stripe.title}</h1>
        </div>
        <p className="mt-1 text-sm text-muted">{r.subtitle}</p>
      </div>

      {state.kind === 'unavailable' ? (
        <div className="rounded-xl border border-border bg-card p-5 text-sm text-foreground">{r.unavailable[state.reason]}</div>
      ) : state.kind === 'error' ? (
        <div className="rounded-xl border border-danger/30 bg-danger/5 p-5 text-sm text-danger">
          {r.error.replace('{message}', state.message)}
        </div>
      ) : (
        <Ready state={state} />
      )}
    </div>
  )
}

function Ready({ state }: { state: Extract<StripeFinancialsState, { kind: 'ready' }> }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const r = t.reports.stripe
  const b = state.balance

  const href = (over: Record<string, string | null>) => {
    const sp = new URLSearchParams({ tab: state.tab, from: state.from, to: state.to })
    if (state.tab === 'transactions' && state.filter !== 'all') sp.set('type', state.filter)
    for (const [k, v] of Object.entries(over)) {
      if (v === null) sp.delete(k)
      else sp.set(k, v)
    }
    return `/reports/stripe?${sp.toString()}`
  }

  const tot = (d: DepositDayRow, f: (x: NonNullable<DepositDayRow['totals']>) => number) =>
    d.totals ? money(f(d.totals)) : '—'
  // One row per deposit day, like Lightspeed Payments: what was sold, given
  // back, charged by Stripe, and what reached the bank.
  const depositColumns: ReportColumn<DepositDayRow>[] = [
    {
      key: 'arrival',
      header: r.columns.arrival,
      render: (d) => (
        <Link href={`/reports/stripe/deposits/${d.id}`} className="font-semibold text-blue hover:text-blue-2 hover:underline">
          {shortDate(d.arrivalDate, timeZone)}
        </Link>
      ),
    },
    { key: 'status', header: r.columns.status, render: (d) => <StatusPill status={d.status} /> },
    { key: 'count', header: r.columns.sales, align: 'right', mono: true, render: (d) => (d.totals ? String(d.totals.chargeCount) : '—') },
    { key: 'gross', header: r.columns.grossSales, align: 'right', mono: true, render: (d) => tot(d, (x) => x.charges) },
    { key: 'refunds', header: r.columns.refunds, align: 'right', mono: true, render: (d) => tot(d, (x) => x.refunds) },
    { key: 'fees', header: r.columns.fees, align: 'right', mono: true, render: (d) => tot(d, (x) => x.fees) },
    { key: 'other', header: r.columns.other, align: 'right', mono: true, render: (d) => tot(d, (x) => x.disputes + x.other) },
    {
      key: 'feePct',
      header: r.columns.feePct,
      align: 'right',
      mono: true,
      render: (d) => pct(d.totals ? feePercent(-d.totals.fees, d.totals.charges) : null),
    },
    {
      key: 'amount',
      header: r.columns.netDeposit,
      align: 'right',
      mono: true,
      render: (d) => <span className="font-semibold">{money(d.amount)}</span>,
    },
    {
      key: 'bank',
      header: r.columns.bank,
      render: (d) => (
        <span className="text-xs text-muted">
          {d.totals ? (d.bank ?? '—') : r.manualShort}
          {d.method === 'instant' ? <span className="ml-2">{r.instant}</span> : null}
        </span>
      ),
    },
  ]
  const shown = state.deposits?.rows ?? []
  const sum = (f: (x: NonNullable<DepositDayRow['totals']>) => number) =>
    shown.reduce((a, d) => a + (d.totals ? f(d.totals) : 0), 0)

  const txnColumns: ReportColumn<TxnRow>[] = [
    { key: 'when', header: r.columns.when, render: (x) => shopDateTime(x.created, state.timezone) },
    { key: 'type', header: r.columns.type, render: (x) => <TxnKindLabel kind={x.kind} /> },
    { key: 'solpawn', header: r.columns.solPawn, mono: true, render: (x) => <SolPawnCell link={x.paymentIntentId ? state.links[x.paymentIntentId] : undefined} /> },
    { key: 'card', header: r.columns.card, mono: true, render: (x) => cardText(x.card) },
    { key: 'name', header: r.columns.customer, render: (x) => x.customerName ?? '—' },
    { key: 'desc', header: r.columns.description, render: (x) => x.description ?? '—' },
    { key: 'gross', header: r.columns.gross, align: 'right', mono: true, render: (x) => money(x.gross) },
    { key: 'fee', header: r.columns.fee, align: 'right', mono: true, render: (x) => (x.fee ? money(-x.fee) : '—') },
    { key: 'net', header: r.columns.net, align: 'right', mono: true, render: (x) => money(x.net) },
    {
      key: 'status',
      header: r.columns.available,
      render: (x) => (x.status === 'pending' ? <StatusPill status="pending" /> : shortDate(x.availableOn, timeZone)),
    },
  ]

  const page = state.tab === 'deposits' ? state.deposits : state.txns

  return (
    <>
      <div className="text-xs text-muted">{state.account === 'own' ? r.accountOwn : r.accountConnect}</div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <BalanceCard label={r.balance.available} value={money(b.available)} help={r.balance.availableHelp} />
        <BalanceCard label={r.balance.pending} value={money(b.pending)} help={r.balance.pendingHelp} />
        <BalanceCard
          label={r.balance.inTransit}
          value={money(b.inTransit)}
          help={b.nextArrival ? r.balance.arrives.replace('{date}', shortDate(b.nextArrival, timeZone)) : r.balance.none}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-border">
        {(['deposits', 'transactions'] as const).map((tab) => (
          <Link
            key={tab}
            href={href({ tab, after: null, type: null })}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold ${
              state.tab === tab ? 'border-gold text-foreground' : 'border-transparent text-muted hover:text-foreground'
            }`}
          >
            {r.tabs[tab]}
          </Link>
        ))}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <DateRangePicker from={state.from} to={state.to} />
        {state.tab === 'transactions' ? (
          <div className="flex gap-2">
            {(['all', 'charge', 'refund'] as const).map((f) => (
              <Link
                key={f}
                href={href({ type: f === 'all' ? null : f, after: null })}
                className={`inline-flex h-9 items-center rounded-full border px-4 text-sm font-semibold ${
                  state.filter === f ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:border-blue'
                }`}
              >
                {r.filter[f]}
              </Link>
            ))}
          </div>
        ) : null}
      </div>

      {state.tab === 'deposits' ? <PendingByDay days={state.pending} /> : null}
      {state.tab === 'transactions' && state.totals ? <RangeTotals totals={state.totals} /> : null}

      <p className="text-xs text-muted">{state.tab === 'deposits' ? r.depositsHelp : r.transactionsHelp}</p>

      {state.tab === 'deposits' ? (
        <>
          <ReportTable rows={shown} columns={depositColumns} empty={r.emptyDeposits} />
          {shown.length > 1 ? (
            <div className="grid grid-cols-2 gap-4 rounded-xl border border-border bg-card p-4 text-sm sm:grid-cols-5">
              <Total label={r.totals.deposits.replace('{count}', String(shown.length))} value={money(shown.reduce((a, d) => a + d.amount, 0))} strong />
              <Total label={r.columns.grossSales} value={money(sum((x) => x.charges))} />
              <Total label={r.columns.refunds} value={money(sum((x) => x.refunds))} />
              <Total label={r.columns.fees} value={money(sum((x) => x.fees))} />
              <Total label={r.columns.other} value={money(sum((x) => x.disputes + x.other))} />
            </div>
          ) : null}
        </>
      ) : (
        <ReportTable rows={state.txns?.rows ?? []} columns={txnColumns} empty={r.emptyTransactions} />
      )}

      <div className="flex items-center justify-between">
        {state.after ? (
          <Link href={href({ after: null })} className="text-sm text-blue hover:text-blue-2 hover:underline">
            {r.newest}
          </Link>
        ) : (
          <span />
        )}
        {page?.hasMore && page.lastId ? (
          <Link
            href={href({ after: page.lastId })}
            className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:border-blue"
          >
            {r.older}
            <CaretRight size={14} weight="bold" />
          </Link>
        ) : null}
      </div>
    </>
  )
}

function pct(v: number | null): string {
  return v === null ? '—' : `${v.toFixed(2)}%`
}

/** Money customers paid that is not in a deposit yet, one row per day. */
function PendingByDay({ days }: { days: PendingDay[] }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const r = t.reports.stripe
  if (days.length === 0) return null
  const all = days.reduce(
    (a, d) => ({ count: a.count + d.count, gross: a.gross + d.gross, fee: a.fee + d.fee, net: a.net + d.net, charged: a.charged + d.charged }),
    { count: 0, gross: 0, fee: 0, net: 0, charged: 0 },
  )
  const columns: ReportColumn<PendingDay>[] = [
    { key: 'day', header: r.pending.day, render: (d) => shortDate(d.day, timeZone) },
    { key: 'count', header: r.columns.sales, align: 'right', mono: true, render: (d) => String(d.count) },
    { key: 'gross', header: r.columns.gross, align: 'right', mono: true, render: (d) => money(d.gross) },
    { key: 'fee', header: r.columns.fee, align: 'right', mono: true, render: (d) => money(-d.fee) },
    { key: 'net', header: r.columns.net, align: 'right', mono: true, render: (d) => <span className="font-semibold">{money(d.net)}</span> },
    { key: 'pct', header: r.columns.feePct, align: 'right', mono: true, render: (d) => pct(d.feePct) },
    { key: 'avail', header: r.columns.available, render: (d) => shortDate(d.availableOn, timeZone) },
  ]
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-foreground">{r.pending.title}</h2>
      <p className="text-xs text-muted">{r.pending.help}</p>
      <ReportTable rows={days} columns={columns} empty="" />
      <div className="grid grid-cols-2 gap-4 rounded-xl border border-border bg-card p-4 text-sm sm:grid-cols-5">
        <Total label={r.pending.total.replace('{count}', String(all.count))} value={money(all.gross)} />
        <Total label={r.columns.fee} value={money(-all.fee)} />
        <Total label={r.columns.net} value={money(all.net)} strong />
        <Total label={r.columns.feePct} value={pct(feePercent(all.fee, all.charged))} />
      </div>
    </section>
  )
}

/** Amount / fee / net of EVERY transaction in the dates, and the fee as a percent of what was charged. */
function RangeTotals({ totals }: { totals: MoneyTotals & { truncated: boolean } }) {
  const { t } = useI18n()
  const r = t.reports.stripe
  return (
    <div className="space-y-2 rounded-xl border border-border bg-card p-4">
      <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-5">
        <Total label={r.totals.transactions} value={String(totals.count)} />
        <Total label={r.columns.gross} value={money(totals.gross)} />
        <Total label={r.columns.fee} value={money(-totals.fee)} />
        <Total label={r.columns.net} value={money(totals.net)} strong />
        <Total label={r.totals.feePct} value={pct(totals.feePct)} strong />
      </div>
      <p className="text-xs text-muted">{totals.truncated ? r.totals.truncated : r.totals.help}</p>
    </div>
  )
}

function Total({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <div className={`font-mono text-foreground ${strong ? 'text-lg font-semibold' : ''}`}>{value}</div>
    </div>
  )
}

function BalanceCard({ label, value, help }: { label: string; value: string; help: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className="mt-1 font-mono text-2xl text-foreground">{value}</div>
      <div className="mt-1 text-xs text-muted">{help}</div>
    </div>
  )
}
