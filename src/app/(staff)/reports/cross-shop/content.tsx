'use client'

import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { ReportPageShell } from '@/components/reports/ReportPageShell'
import { formatMoney, formatNumber } from '@/lib/format/money'
import { change, MONEY_METRICS, PERIOD_METRICS, type PeriodMetric, type PeriodValues } from '@/lib/portfolio/compare'
import type { StoreRollupRow } from '@/lib/portfolio/rollup'

type Total = Omit<StoreRollupRow, 'id' | 'name'>

export default function CrossShopContent({
  from,
  to,
  priorFrom,
  priorTo,
  rows,
  total,
}: {
  from: string
  to: string
  priorFrom: string
  priorTo: string
  rows: StoreRollupRow[]
  total: Total
}) {
  const { t } = useI18n()
  const c = t.reports.crossShop
  const fmt = (m: PeriodMetric, v: number) => (MONEY_METRICS.has(m) ? formatMoney(v) : formatNumber(v))

  const tiles = [
    { label: c.metric.salesNet, value: formatMoney(total.current.salesNet) },
    { label: c.metric.interest, value: formatMoney(total.current.interest) },
    { label: c.metric.pawnsPrincipal, value: formatMoney(total.current.pawnsPrincipal) },
    { label: c.principalOut, value: formatMoney(total.principalOut) },
  ]

  const Cell = ({ m, cur, prior, strong }: { m: PeriodMetric; cur: PeriodValues; prior: PeriodValues; strong?: boolean }) => {
    const d = change(cur[m], prior[m])
    return (
      <td className="px-3 py-2 text-right align-top">
        <div className={`font-mono ${strong ? 'font-bold' : ''}`}>{fmt(m, cur[m])}</div>
        <div className="font-mono text-[11px] text-muted" title={`${c.prior}: ${fmt(m, prior[m])}`}>
          {d === null ? '—' : `${d >= 0 ? '+' : ''}${Math.round(d * 100)}%`}
        </div>
      </td>
    )
  }

  return (
    <ReportPageShell title={c.title} slug="cross-shop" from={from} to={to} totals={tiles}>
      <p className="text-xs text-muted">
        {c.compareNote.replace('{from}', priorFrom).replace('{to}', priorTo)}{' '}
        <Link href="/all-stores" className="text-blue hover:underline">{t.nav.allStores}</Link>
      </p>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[1100px] text-sm">
          <thead>
            <tr className="border-b border-border bg-background/50 text-[11px] uppercase tracking-wide text-muted">
              <th className="px-3 py-2.5 text-left font-semibold">{c.store}</th>
              {PERIOD_METRICS.map((m) => (
                <th key={m} className="px-3 py-2.5 text-right font-semibold">{c.metric[m]}</th>
              ))}
              <th className="px-3 py-2.5 text-right font-semibold">{c.openLoans}</th>
              <th className="px-3 py-2.5 text-right font-semibold">{c.principalOut}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-3 py-2 align-top font-semibold text-foreground">{r.name}</td>
                {PERIOD_METRICS.map((m) => (
                  <Cell key={m} m={m} cur={r.current} prior={r.prior} />
                ))}
                <td className="px-3 py-2 text-right align-top font-mono">{formatNumber(r.openLoans)}</td>
                <td className="px-3 py-2 text-right align-top font-mono">{formatMoney(r.principalOut)}</td>
              </tr>
            ))}
            <tr className="bg-background/50">
              <td className="px-3 py-2 align-top font-bold text-foreground">{c.total}</td>
              {PERIOD_METRICS.map((m) => (
                <Cell key={m} m={m} cur={total.current} prior={total.prior} strong />
              ))}
              <td className="px-3 py-2 text-right align-top font-mono font-bold">{formatNumber(total.openLoans)}</td>
              <td className="px-3 py-2 text-right align-top font-mono font-bold">{formatMoney(total.principalOut)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </ReportPageShell>
  )
}
