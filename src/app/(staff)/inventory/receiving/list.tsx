'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus, Truck } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { InvoiceStatusBadge } from '@/components/inventory/Payables'
import { invoiceBalance, type InvoiceView, type OwedSummary, owesNothing } from '@/lib/inventory/payables'

export type ReceivingFilter = 'all' | 'unpaid' | 'overdue' | 'paid'

export default function ReceivingList({
  rows,
  owed,
  today,
  vendors,
  vendorFilter,
  statusFilter,
}: {
  rows: InvoiceView[]
  /** For the vendor picked, or the whole shop. */
  owed: OwedSummary
  today: string
  vendors: Array<{ id: string; name: string }>
  vendorFilter: string | null
  statusFilter: ReceivingFilter
}) {
  const { t } = useI18n()
  const tr = t.inventory.receiving
  const tp = tr.pay
  const invoicesText = (n: number) => (n === 1 ? tp.invoicesCountOne : tp.invoicesCount.replace('{n}', String(n)))
  const router = useRouter()
  const href = (vendor: string | null, status: ReceivingFilter) => {
    const sp = new URLSearchParams()
    if (vendor) sp.set('vendor', vendor)
    if (status !== 'all') sp.set('status', status)
    const q = sp.toString()
    return q ? `/inventory/receiving?${q}` : '/inventory/receiving'
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{tr.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">{tr.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/inventory/receiving/vendors" className={OUTLINE_BTN}>
            <Truck size={16} weight="bold" />
            {tr.vendorsLink}
          </Link>
          <Link href="/inventory/receiving/new" className={`${PRIMARY_BTN} h-11`}>
            <Plus size={16} weight="bold" />
            {tr.receive}
          </Link>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Link
          href={href(vendorFilter, 'unpaid')}
          className={`rounded-xl border border-border bg-card px-4 py-3 transition-all hover:-translate-y-1 hover:shadow-lg ${FOCUS}`}
        >
          <div className={LABEL}>{tp.owed}</div>
          <div className="font-mono text-2xl font-bold text-foreground">{formatMoney(owed.owed)}</div>
          <div className="text-sm text-text-secondary">{invoicesText(owed.openCount)}</div>
        </Link>
        <Link
          href={href(vendorFilter, 'overdue')}
          className={`rounded-xl border bg-card px-4 py-3 transition-all hover:-translate-y-1 hover:shadow-lg ${FOCUS} ${
            owed.overdue > 0 ? 'border-danger/50' : 'border-border'
          }`}
        >
          <div className={LABEL}>{tp.overdue}</div>
          <div className={`font-mono text-2xl font-bold ${owed.overdue > 0 ? 'text-danger' : 'text-foreground'}`}>
            {formatMoney(owed.overdue)}
          </div>
          <div className="text-sm text-text-secondary">{invoicesText(owed.overdueCount)}</div>
        </Link>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        {vendors.length > 0 ? (
          <label className="block w-64">
            <span className={`block ${LABEL}`}>{tr.colVendor}</span>
            <select
              value={vendorFilter ?? ''}
              onChange={(e) => router.push(href(e.target.value || null, statusFilter))}
              className={`${INPUT} mt-1`}
            >
              <option value="">{tr.allVendors}</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <div className="flex flex-wrap gap-1">
          {(['all', 'unpaid', 'overdue', 'paid'] as const).map((f) => (
            <Link
              key={f}
              href={href(vendorFilter, f)}
              aria-current={statusFilter === f ? 'page' : undefined}
              className={`inline-flex h-11 items-center rounded-md border px-4 text-sm font-semibold ${FOCUS} ${
                statusFilter === f ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'
              }`}
            >
              {tp.filters[f]}
            </Link>
          ))}
        </div>
      </div>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary">{tr.none}</p>
        ) : (
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-background">
              <tr className="text-left">
                <th className={`${LABEL} px-4 py-2`}>{tr.colNumber}</th>
                <th className={`${LABEL} px-4 py-2`}>{tr.colDate}</th>
                <th className={`${LABEL} px-4 py-2`}>{tr.colVendor}</th>
                <th className={`${LABEL} px-4 py-2`}>{tr.colInvoice}</th>
                <th className={`${LABEL} px-4 py-2`}>{tp.colDue}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{tr.colTotal}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{tp.colPaid}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{tp.colBalance}</th>
                <th className={`${LABEL} px-4 py-2`}>{tr.colStatus}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const balance = invoiceBalance(r.total, r.paid, owesNothing(r))
                return (
                  <tr key={r.id} className="border-t border-border hover:bg-background">
                    <td className="px-4 py-2">
                      <Link href={`/inventory/receiving/${r.id}`} className="font-mono font-bold text-blue hover:underline">
                        {r.receipt_number}
                      </Link>
                      {r.kind === 'memo_bill' || r.on_memo ? (
                        <span className="ml-2 rounded-md bg-info/10 px-1.5 py-0.5 text-xs font-semibold text-info">{t.memo.billTag}</span>
                      ) : null}
                      {r.kind === 'repair_bill' ? (
                        <span className="ml-2 rounded-md bg-info/10 px-1.5 py-0.5 text-xs font-semibold text-info">{t.sendout.billTag}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2 text-text-secondary">{r.received_on}</td>
                    <td className="px-4 py-2 font-semibold text-foreground">
                      <Link href={`/inventory/receiving/vendors/${r.vendor_id}`} className="hover:underline">
                        {r.vendor}
                      </Link>
                    </td>
                    <td className="px-4 py-2">{r.invoice_number ?? '—'}</td>
                    <td className={`px-4 py-2 ${balance > 0 && r.due_on < today ? 'font-semibold text-danger' : ''}`}>
                      {balance > 0 ? r.due_on : '—'}
                    </td>
                    <td className="px-4 py-2 text-right font-mono">{formatMoney(r.total)}</td>
                    <td className="px-4 py-2 text-right font-mono">{formatMoney(r.paid)}</td>
                    <td className="px-4 py-2 text-right font-mono font-semibold">{formatMoney(balance)}</td>
                    <td className="px-4 py-2">
                      <InvoiceStatusBadge invoice={r} today={today} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
