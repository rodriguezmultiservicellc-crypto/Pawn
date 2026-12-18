'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { InvoiceStatusBadge, PaymentsTable, VendorPaymentDialog } from '@/components/inventory/Payables'
import { invoiceBalance, type InvoiceView, type OwedSummary, type PaymentView, owesNothing } from '@/lib/inventory/payables'
import type { Vendor } from '@/lib/inventory/receiving'

export default function VendorAccount({
  vendor,
  invoices,
  payments,
  owed,
  today,
}: {
  vendor: Vendor
  invoices: InvoiceView[]
  payments: PaymentView[]
  owed: OwedSummary
  today: string
}) {
  const { t } = useI18n()
  const tr = t.inventory.receiving
  const tp = tr.pay
  const invoicesText = (n: number) => (n === 1 ? tp.invoicesCountOne : tp.invoicesCount.replace('{n}', String(n)))
  const [paying, setPaying] = useState(false)
  const contact = [vendor.contact_name, vendor.phone, vendor.email].filter(Boolean).join(' · ')

  return (
    <div className="space-y-5">
      <Link
        href="/inventory/receiving/vendors"
        className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
      >
        <ArrowLeft size={14} weight="bold" />
        {tr.vendors.title}
      </Link>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{vendor.name}</h1>
          {contact ? <p className="mt-1 text-sm text-text-secondary">{contact}</p> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/inventory/receiving/new" className={OUTLINE_BTN}>
            <Plus size={16} weight="bold" />
            {tr.receive}
          </Link>
          {owed.owed > 0 ? (
            <button type="button" onClick={() => setPaying(true)} className={`${PRIMARY_BTN} h-11`}>
              {tp.payVendor}
            </button>
          ) : null}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <div className={LABEL}>{tp.colOwed}</div>
          <div className="font-mono text-2xl font-bold text-foreground">{formatMoney(owed.owed)}</div>
          <div className="text-sm text-text-secondary">{invoicesText(owed.openCount)}</div>
        </div>
        <div className={`rounded-xl border bg-card px-4 py-3 ${owed.overdue > 0 ? 'border-danger/50' : 'border-border'}`}>
          <div className={LABEL}>{tp.overdue}</div>
          <div className={`font-mono text-2xl font-bold ${owed.overdue > 0 ? 'text-danger' : 'text-foreground'}`}>
            {formatMoney(owed.overdue)}
          </div>
          <div className="text-sm text-text-secondary">{invoicesText(owed.overdueCount)}</div>
        </div>
      </div>

      <section className="rounded-xl border border-border bg-card">
        <h2 className="border-b border-border px-4 py-3 text-base font-bold text-foreground">{tp.allInvoices}</h2>
        {invoices.length === 0 ? (
          <p className="px-4 py-3 text-sm text-text-secondary">{tr.none}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="text-left">
                  <th className={`${LABEL} px-4 py-1.5`}>{tr.colNumber}</th>
                  <th className={`${LABEL} px-4 py-1.5`}>{tr.colDate}</th>
                  <th className={`${LABEL} px-4 py-1.5`}>{tr.colInvoice}</th>
                  <th className={`${LABEL} px-4 py-1.5`}>{tp.colDue}</th>
                  <th className={`${LABEL} px-4 py-1.5 text-right`}>{tr.colTotal}</th>
                  <th className={`${LABEL} px-4 py-1.5 text-right`}>{tp.colPaid}</th>
                  <th className={`${LABEL} px-4 py-1.5 text-right`}>{tp.colBalance}</th>
                  <th className={`${LABEL} px-4 py-1.5`}>{tr.colStatus}</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((i) => {
                  const balance = invoiceBalance(i.total, i.paid, owesNothing(i))
                  return (
                    <tr key={i.id} className="border-t border-border">
                      <td className="px-4 py-2">
                        <Link href={`/inventory/receiving/${i.id}`} className="font-mono font-bold text-blue hover:underline">
                          {i.receipt_number}
                        </Link>
                      </td>
                      <td className="px-4 py-2 text-text-secondary">{i.received_on}</td>
                      <td className="px-4 py-2">{i.invoice_number ?? '—'}</td>
                      <td className={`px-4 py-2 ${balance > 0 && i.due_on < today ? 'font-semibold text-danger' : ''}`}>
                        {balance > 0 ? i.due_on : '—'}
                      </td>
                      <td className="px-4 py-2 text-right font-mono">{formatMoney(i.total)}</td>
                      <td className="px-4 py-2 text-right font-mono">{formatMoney(i.paid)}</td>
                      <td className="px-4 py-2 text-right font-mono font-semibold">{formatMoney(balance)}</td>
                      <td className="px-4 py-2">
                        <InvoiceStatusBadge invoice={i} today={today} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-border bg-card">
        <h2 className="border-b border-border px-4 py-3 text-base font-bold text-foreground">{tp.payments}</h2>
        <PaymentsTable payments={payments} />
      </section>

      {paying ? (
        <VendorPaymentDialog
          vendor={{ id: vendor.id, name: vendor.name }}
          invoices={invoices}
          today={today}
          onClose={() => setPaying(false)}
        />
      ) : null}
    </div>
  )
}
