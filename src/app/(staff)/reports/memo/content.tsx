'use client'

import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { ReportPageShell } from '@/components/reports/ReportPageShell'
import { ReportTable, type ReportColumn } from '@/components/reports/ReportTable'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { formatCalendarDate } from '@/lib/format/date'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import type { MemoActivityRow, MemoNowByVendor, MemoOwedBill, MemoReport, MemoVendorActivity } from '@/lib/reports/memo'

export default function MemoReportContent({ from, to, report }: { from: string; to: string; report: MemoReport }) {
  const timeZone = useShopTimeZone()
  const { t, lang } = useI18n()
  const r = t.reports.memo
  const c = r.columns
  const link = 'text-blue hover:text-blue-2 hover:underline'

  const nowColumns: ReportColumn<MemoNowByVendor>[] = [
    { key: 'vendor', header: c.vendor, render: (v) => v.vendor },
    { key: 'pieces', header: c.pieces, align: 'right', mono: true, render: (v) => String(v.pieces) },
    { key: 'cost', header: c.cost, align: 'right', mono: true, render: (v) => formatMoney(v.cost) },
    {
      key: 'past',
      header: c.pastDue,
      align: 'right',
      mono: true,
      render: (v) => <span className={v.past_due > 0 ? 'font-semibold text-danger' : ''}>{v.past_due}</span>,
    },
    { key: 'soon', header: c.dueSoon, align: 'right', mono: true, render: (v) => String(v.due_soon) },
  ]

  const vendorColumns: ReportColumn<MemoVendorActivity>[] = [
    { key: 'vendor', header: c.vendor, render: (v) => v.vendor },
    { key: 'marked', header: c.marked, align: 'right', mono: true, render: (v) => String(v.marked) },
    { key: 'sold', header: c.sold, align: 'right', mono: true, render: (v) => String(v.sold) },
    { key: 'bought', header: c.bought, align: 'right', mono: true, render: (v) => String(v.bought) },
    { key: 'returned', header: c.returned, align: 'right', mono: true, render: (v) => String(v.returned) },
    { key: 'owed', header: c.owedCost, align: 'right', mono: true, render: (v) => formatMoney(v.owed_cost) },
    { key: 'sales', header: c.sale, align: 'right', mono: true, render: (v) => formatMoney(v.sales) },
    { key: 'margin', header: c.margin, align: 'right', mono: true, render: (v) => formatMoney(v.margin) },
    { key: 'gold', header: c.goldValue, align: 'right', mono: true, render: (v) => (v.gold_value > 0 ? formatMoney(v.gold_value) : '—') },
  ]

  const activityColumns: ReportColumn<MemoActivityRow>[] = [
    { key: 'when', header: c.when, render: (x) => shortDateTime(x.at, timeZone) },
    {
      key: 'what',
      header: c.what,
      render: (x) => (
        <span>
          {r.kinds[x.kind]}
          {x.undone ? <span className="ml-1 text-xs text-warning">({r.undone})</span> : null}
        </span>
      ),
    },
    {
      key: 'piece',
      header: c.piece,
      render: (x) => (
        <span>
          <Link href={`/inventory/${x.item_id}`} className={`font-mono ${link}`}>
            {x.sku ?? '—'}
          </Link>{' '}
          <span className="text-text-secondary">{x.description ?? ''}</span>
        </span>
      ),
    },
    { key: 'vendor', header: c.vendor, render: (x) => x.vendor },
    {
      key: 'saleDay',
      header: c.saleDayCol,
      mono: true,
      render: (x) => (x.kind === 'sold' || x.kind === 'bought' ? formatCalendarDate(x.day, lang) : '—'),
    },
    {
      key: 'weight',
      header: c.weight,
      align: 'right',
      mono: true,
      render: (x) => (x.weight_grams == null ? '—' : `${x.weight_grams} g${x.purity ? ` · ${x.purity}` : ''}`),
    },
    { key: 'goldOz', header: c.goldOz, align: 'right', mono: true, render: (x) => (x.gold_oz == null ? '—' : formatMoney(x.gold_oz)) },
    { key: 'goldValue', header: c.goldValue, align: 'right', mono: true, render: (x) => (x.gold_value == null ? '—' : formatMoney(x.gold_value)) },
    { key: 'cost', header: c.cost, align: 'right', mono: true, render: (x) => formatMoney(x.cost) },
    {
      key: 'sale',
      header: c.sale,
      align: 'right',
      mono: true,
      render: (x) =>
        x.sale_price == null ? (
          '—'
        ) : x.sale_id ? (
          <Link href={`/pos/sales/${x.sale_id}`} className={link}>
            {formatMoney(x.sale_price)}
          </Link>
        ) : (
          formatMoney(x.sale_price)
        ),
    },
    { key: 'margin', header: c.margin, align: 'right', mono: true, render: (x) => (x.margin == null ? '—' : formatMoney(x.margin)) },
    {
      key: 'bill',
      header: c.bill,
      mono: true,
      render: (x) =>
        x.bill_id ? (
          <Link href={`/inventory/receiving/${x.bill_id}`} className={link}>
            {x.bill_number ?? '—'}
          </Link>
        ) : (
          '—'
        ),
    },
  ]

  const owedColumns: ReportColumn<MemoOwedBill>[] = [
    {
      key: 'bill',
      header: c.bill,
      mono: true,
      render: (b) => (
        <Link href={`/inventory/receiving/${b.bill_id}`} className={link}>
          {b.bill_number}
        </Link>
      ),
    },
    { key: 'vendor', header: c.vendor, render: (b) => b.vendor },
    { key: 'day', header: c.saleDay, render: (b) => formatCalendarDate(b.sale_day, lang) },
    {
      key: 'due',
      header: c.due,
      render: (b) => <span className={b.overdue ? 'font-semibold text-danger' : ''}>{formatCalendarDate(b.due_on, lang)}</span>,
    },
    { key: 'total', header: c.total, align: 'right', mono: true, render: (b) => formatMoney(b.total) },
    { key: 'paid', header: c.paid, align: 'right', mono: true, render: (b) => formatMoney(b.paid) },
    { key: 'balance', header: c.balance, align: 'right', mono: true, render: (b) => formatMoney(b.balance) },
  ]

  const tt = r.totals
  const totals = [
    { label: tt.nowPieces, value: String(report.totals.now_pieces) },
    { label: tt.nowCost, value: formatMoney(report.totals.now_cost) },
    { label: tt.pastDue, value: String(report.totals.past_due) },
    { label: tt.sold, value: String(report.totals.sold) },
    { label: tt.sales, value: formatMoney(report.totals.sales) },
    { label: tt.margin, value: formatMoney(report.totals.margin) },
    { label: tt.owed, value: formatMoney(report.totals.owed) },
    { label: tt.overdue, value: formatMoney(report.totals.overdue) },
  ]

  return (
    <ReportPageShell title={t.reports.landing.memo.title} slug="memo" from={from} to={to} totals={totals}>
      <p className="text-sm text-muted">{r.subtitle}</p>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{r.nowTitle}</h2>
        <ReportTable rows={report.now} columns={nowColumns} empty={r.emptyNow} />
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{r.byVendorTitle}</h2>
        <ReportTable rows={report.byVendor} columns={vendorColumns} empty={r.empty} />
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{r.activityTitle}</h2>
        <ReportTable rows={report.activity} columns={activityColumns} empty={r.empty} />
      </section>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{r.owedTitle}</h2>
        <ReportTable rows={report.owed} columns={owedColumns} empty={r.emptyOwed} />
      </section>
    </ReportPageShell>
  )
}
