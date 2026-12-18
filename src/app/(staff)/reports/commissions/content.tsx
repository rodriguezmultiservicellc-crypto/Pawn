'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL } from '@/lib/ui/ledger'
import { ReportPageShell } from '@/components/reports/ReportPageShell'
import { ReportTable, type ReportColumn } from '@/components/reports/ReportTable'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { rateToPercent } from '@/lib/team/commissions'
import type { CommissionLine, CommissionReport } from '@/lib/team/commissions-server'

export default function CommissionReportContent({
  from,
  to,
  report,
  who,
  userId,
  canAll,
}: {
  from: string
  to: string
  report: CommissionReport
  who: 'all' | string
  userId: string
  canAll: boolean
}) {
  const { t } = useI18n()
  const timeZone = useShopTimeZone()
  const r = t.commissions.report
  const c = r.columns
  const router = useRouter()
  const link = 'text-blue hover:text-blue-2 hover:underline'
  const whoParam = who === 'all' ? 'all' : who === userId ? 'me' : who

  type Total = CommissionReport['totals'][number]
  const totalColumns: ReportColumn<Total>[] = [
    { key: 'person', header: c.person, render: (x) => x.name },
    { key: 'lines', header: c.lines, align: 'right', mono: true, render: (x) => String(x.lines) },
    { key: 'earned', header: c.earned, align: 'right', mono: true, render: (x) => formatMoney(x.earned) },
    { key: 'back', header: c.takenBack, align: 'right', mono: true, render: (x) => formatMoney(x.takenBack) },
    { key: 'net', header: c.net, align: 'right', mono: true, render: (x) => <span className="font-semibold">{formatMoney(x.net)}</span> },
  ]
  const lineColumns: ReportColumn<CommissionLine>[] = [
    { key: 'when', header: c.when, render: (x) => shortDateTime(x.created_at, timeZone) },
    { key: 'person', header: c.person, render: (x) => x.user_name },
    { key: 'what', header: c.what, render: (x) => (r.reasons as Record<string, string>)[x.reason] ?? x.reason },
    {
      key: 'record',
      header: c.record,
      mono: true,
      render: (x) =>
        x.sale_id ? (
          <Link href={`/pos/sales/${x.sale_id}`} className={link}>
            {x.sale_number ?? '—'}
          </Link>
        ) : x.repair_ticket_id ? (
          <Link href={`/repair/${x.repair_ticket_id}`} className={link}>
            {x.ticket_number ?? '—'}
          </Link>
        ) : (
          '—'
        ),
    },
    { key: 'item', header: c.item, render: (x) => x.description ?? (x.source === 'repair' ? t.commissions.settings.repair : '—') },
    { key: 'basis', header: c.basis, align: 'right', mono: true, render: (x) => formatMoney(x.basis) },
    { key: 'rate', header: c.rate, align: 'right', mono: true, render: (x) => `${rateToPercent(x.rate)}%` },
    {
      key: 'amount',
      header: c.amount,
      align: 'right',
      mono: true,
      render: (x) => <span className={x.amount < 0 ? 'text-danger' : ''}>{formatMoney(x.amount)}</span>,
    },
  ]

  return (
    <ReportPageShell
      title={t.reports.landing.commissions.title}
      slug="commissions"
      from={from}
      to={to}
      exportExtra={canAll ? { who: whoParam } : undefined}
      totals={[
        { label: r.totals.net, value: formatMoney(report.net) },
        { label: r.totals.people, value: String(report.totals.length) },
      ]}
    >
      <p className="text-sm text-muted">{r.subtitle}</p>
      {canAll ? (
        <label className="block w-64">
          <span className={`block ${LABEL}`}>{r.who}</span>
          <select
            value={whoParam}
            onChange={(e) => {
              const sp = new URLSearchParams({ from, to, who: e.target.value })
              router.push(`/reports/commissions?${sp.toString()}`)
            }}
            className={`${INPUT} mt-1`}
          >
            <option value="all">{r.everyone}</option>
            <option value="me">{r.mine}</option>
            {report.staff
              .filter((s) => s.id !== userId)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        </label>
      ) : null}
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">{r.byPerson}</h2>
        <ReportTable rows={report.totals} columns={totalColumns} empty={r.empty} />
      </section>
      {report.lines.length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-foreground">{r.eachLine}</h2>
          <ReportTable rows={report.lines} columns={lineColumns} />
        </section>
      ) : null}
    </ReportPageShell>
  )
}
