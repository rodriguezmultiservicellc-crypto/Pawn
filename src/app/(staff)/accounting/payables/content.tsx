'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { LABEL } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { invoiceBalance, type InvoiceView, type OwedSummary } from '@/lib/inventory/payables'
import { InvoiceStatusBadge } from '@/components/inventory/Payables'

type Kind = 'all' | InvoiceView['kind']
type VendorRow = OwedSummary & { id: string; name: string; oldestDue: string | null }

export default function PayablesContent({
  summary,
  soon,
  vendors,
  bills,
  today,
}: {
  summary: OwedSummary
  soon: { amount: number; count: number }
  vendors: VendorRow[]
  bills: InvoiceView[]
  today: string
}) {
  const { t } = useI18n()
  const x = t.accounting.payables
  const [kind, setKind] = useState<Kind>('all')
  const shown = kind === 'all' ? bills : bills.filter((b) => b.kind === kind)
  const kindLabel = (k: InvoiceView['kind']) => x.kinds[k]

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{x.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.subtitle}</p>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <div className={LABEL}>{x.statOwed}</div>
          <div className="font-mono text-2xl font-bold text-foreground">{formatMoney(summary.owed)}</div>
          <div className="text-sm text-text-secondary">{x.bills.replace('{n}', String(summary.openCount))}</div>
        </div>
        <div className={`rounded-xl border bg-card px-4 py-3 ${summary.overdue > 0 ? 'border-danger/50' : 'border-border'}`}>
          <div className={LABEL}>{x.statOverdue}</div>
          <div className={`font-mono text-2xl font-bold ${summary.overdue > 0 ? 'text-danger' : 'text-foreground'}`}>{formatMoney(summary.overdue)}</div>
          <div className="text-sm text-text-secondary">{x.bills.replace('{n}', String(summary.overdueCount))}</div>
        </div>
        <div className={`rounded-xl border bg-card px-4 py-3 ${soon.count > 0 ? 'border-warning/50' : 'border-border'}`}>
          <div className={LABEL}>{x.statSoon}</div>
          <div className="font-mono text-2xl font-bold text-foreground">{formatMoney(soon.amount)}</div>
          <div className="text-sm text-text-secondary">{x.bills.replace('{n}', String(soon.count))}</div>
        </div>
      </div>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <h2 className="px-4 pt-3 font-semibold text-foreground">{x.byVendor}</h2>
        {vendors.length === 0 ? (
          <p className="px-4 py-4 text-sm text-text-secondary">{x.nothingOwed}</p>
        ) : (
          <table className="mt-2 w-full min-w-[720px] text-sm">
            <thead className="bg-background">
              <tr className="text-left">
                <th className={`${LABEL} px-4 py-2`}>{x.colVendor}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{x.colOwed}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{x.colOverdue}</th>
                <th className={`${LABEL} px-4 py-2`}>{x.colOldest}</th>
                <th className={`${LABEL} px-4 py-2`} />
              </tr>
            </thead>
            <tbody>
              {vendors.map((v) => (
                <tr key={v.id} className="border-t border-border hover:bg-background">
                  <td className="px-4 py-2 font-semibold text-foreground">{v.name}</td>
                  <td className="px-4 py-2 text-right font-mono">{formatMoney(v.owed)}</td>
                  <td className={`px-4 py-2 text-right font-mono ${v.overdue > 0 ? 'font-semibold text-danger' : ''}`}>{formatMoney(v.overdue)}</td>
                  <td className={`px-4 py-2 ${v.oldestDue && v.oldestDue < today ? 'text-danger' : 'text-text-secondary'}`}>{v.oldestDue ?? '—'}</td>
                  <td className="px-4 py-2 text-right">
                    <Link href={`/inventory/receiving/vendors/${v.id}`} className="font-semibold text-blue hover:underline">
                      {x.payLink}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-3">
          <h2 className="font-semibold text-foreground">{x.openBills}</h2>
          <div className="flex flex-wrap gap-1" role="group" aria-label={x.openBills}>
            {(['all', 'stock', 'memo_bill', 'repair_bill'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                onClick={() => setKind(k)}
                className={`rounded-md border px-3 py-1 text-sm font-semibold ${kind === k ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'}`}
              >
                {k === 'all' ? x.kindAll : kindLabel(k)}
              </button>
            ))}
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="px-4 py-4 text-sm text-text-secondary">{x.nothingOwed}</p>
        ) : (
          <table className="mt-2 w-full min-w-[820px] text-sm">
            <thead className="bg-background">
              <tr className="text-left">
                <th className={`${LABEL} px-4 py-2`}>{x.colBill}</th>
                <th className={`${LABEL} px-4 py-2`}>{x.colKind}</th>
                <th className={`${LABEL} px-4 py-2`}>{x.colVendor}</th>
                <th className={`${LABEL} px-4 py-2`}>{x.colDue}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{x.colBalance}</th>
                <th className={`${LABEL} px-4 py-2`}>{x.colStatus}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((b) => (
                <tr key={b.id} className="border-t border-border hover:bg-background">
                  <td className="px-4 py-2">
                    <Link href={`/inventory/receiving/${b.id}`} className="font-mono font-bold text-blue hover:underline">
                      {b.receipt_number}
                    </Link>
                    {b.invoice_number ? <span className="ml-2 text-text-secondary">{b.invoice_number}</span> : null}
                  </td>
                  <td className="px-4 py-2 text-text-secondary">{kindLabel(b.kind)}</td>
                  <td className="px-4 py-2 font-semibold text-foreground">{b.vendor}</td>
                  <td className={`px-4 py-2 ${b.due_on < today ? 'font-semibold text-danger' : ''}`}>{b.due_on}</td>
                  <td className="px-4 py-2 text-right font-mono font-semibold">{formatMoney(invoiceBalance(b.total, b.paid))}</td>
                  <td className="px-4 py-2">
                    <InvoiceStatusBadge invoice={b} today={today} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
