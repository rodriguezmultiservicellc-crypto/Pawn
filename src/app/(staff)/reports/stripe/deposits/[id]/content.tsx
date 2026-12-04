'use client'

import Link from 'next/link'
import { CaretLeft, DownloadSimple } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { ReportTable, type ReportColumn } from '@/components/reports/ReportTable'
import { formatMoney, shortDate } from '@/lib/format/money'
import { shopDateTime } from '@/lib/pos/receipt-thermal'
import { centsToDollars, type DepositDetail, type DepositTotals, type SolPawnLink, type TxnRow } from '@/lib/stripe/financials'
import { SolPawnCell, StatusPill, TxnKindLabel, cardText } from '../../parts'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

type State =
  | { kind: 'error'; message: string }
  | { kind: 'ready'; detail: DepositDetail; totals: DepositTotals; links: Record<string, SolPawnLink>; timezone: string }

const money = (cents: number) => formatMoney(centsToDollars(cents))

export default function DepositContent({ state }: { state: State }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const r = t.reports.stripe
  const d = r.deposit

  const back = (
    <Link href="/reports/stripe" className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground">
      <CaretLeft size={14} weight="regular" />
      {d.back}
    </Link>
  )
  if (state.kind === 'error') {
    return (
      <div className="space-y-5">
        {back}
        <div className="rounded-xl border border-danger/30 bg-danger/5 p-5 text-sm text-danger">
          {r.error.replace('{message}', state.message)}
        </div>
      </div>
    )
  }

  const { detail, totals, links, timezone } = state
  const dep = detail.deposit
  const rows = detail.rows.filter((x) => x.kind !== 'payout')
  const matches = totals.net === dep.amount

  const columns: ReportColumn<TxnRow>[] = [
    { key: 'when', header: r.columns.when, render: (x) => shopDateTime(x.created, timezone) },
    { key: 'type', header: r.columns.type, render: (x) => <TxnKindLabel kind={x.kind} /> },
    { key: 'solpawn', header: r.columns.solPawn, mono: true, render: (x) => <SolPawnCell link={x.paymentIntentId ? links[x.paymentIntentId] : undefined} /> },
    { key: 'card', header: r.columns.card, mono: true, render: (x) => cardText(x.card) },
    { key: 'name', header: r.columns.customer, render: (x) => x.customerName ?? '—' },
    { key: 'desc', header: r.columns.description, render: (x) => x.description ?? '—' },
    { key: 'gross', header: r.columns.gross, align: 'right', mono: true, render: (x) => money(x.gross) },
    { key: 'fee', header: r.columns.fee, align: 'right', mono: true, render: (x) => (x.fee ? money(-x.fee) : '—') },
    { key: 'net', header: r.columns.net, align: 'right', mono: true, render: (x) => money(x.net) },
  ]

  return (
    <div className="space-y-5">
      <div>
        {back}
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-2xl font-bold text-foreground">{d.title.replace('{amount}', money(dep.amount))}</h1>
          <StatusPill status={dep.status} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 rounded-xl border border-border bg-card p-4 text-sm sm:grid-cols-4">
        <Fact label={d.arrival} value={shortDate(dep.arrivalDate, timeZone)} />
        <Fact label={d.created} value={shopDateTime(dep.created, timezone)} />
        <Fact label={d.bank} value={dep.bank ?? '—'} />
        <Fact label={d.method} value={dep.method === 'instant' ? r.instant : d.standard} />
      </div>
      {dep.failureMessage ? (
        <div className="rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm text-danger">
          {d.failure.replace('{message}', dep.failureMessage)}
        </div>
      ) : null}

      {detail.manual ? (
        <div className="rounded-xl border border-border bg-card p-5 text-sm text-foreground">{d.manual}</div>
      ) : (
        <>
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3 lg:grid-cols-6">
              <Fact label={d.charges.replace('{count}', String(totals.chargeCount))} value={money(totals.charges)} mono />
              <Fact label={d.refunds.replace('{count}', String(totals.refundCount))} value={money(totals.refunds)} mono />
              <Fact label={d.disputes} value={money(totals.disputes)} mono />
              <Fact label={d.fees} value={money(totals.fees)} mono />
              <Fact label={d.other} value={money(totals.other)} mono />
              <Fact label={d.net} value={money(dep.amount)} mono strong />
            </div>
            <p className={`mt-3 text-xs ${matches ? 'text-success' : 'text-warning'}`}>
              {matches ? d.matches : d.mismatch.replace('{net}', money(totals.net))}
            </p>
          </div>

          {detail.truncated ? (
            <div className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-sm text-foreground">{d.truncated}</div>
          ) : null}

          <div className="flex justify-end">
            <a
              href={`/api/reports/stripe/deposits/${dep.id}/csv`}
              className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:border-blue"
            >
              <DownloadSimple size={14} weight="bold" />
              {d.csv}
            </a>
          </div>

          <ReportTable rows={rows} columns={columns} empty={r.emptyTransactions} />
        </>
      )}
    </div>
  )
}

function Fact({ label, value, mono, strong }: { label: string; value: string; mono?: boolean; strong?: boolean }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <div className={`${mono ? 'font-mono' : ''} ${strong ? 'text-lg font-semibold' : ''} text-foreground`}>{value}</div>
    </div>
  )
}
