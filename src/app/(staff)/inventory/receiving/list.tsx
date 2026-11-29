'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plus, Truck } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'

export type ReceiptRow = {
  id: string
  receipt_number: string
  invoice_number: string | null
  received_on: string
  total_cost: number
  item_count: number
  vendor: string
}

export default function ReceivingList({
  rows,
  vendors,
  vendorFilter,
}: {
  rows: ReceiptRow[]
  vendors: Array<{ id: string; name: string }>
  vendorFilter: string | null
}) {
  const { t } = useI18n()
  const tr = t.inventory.receiving
  const router = useRouter()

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

      {vendors.length > 0 ? (
        <label className="block max-w-xs">
          <span className={LABEL}>{tr.colVendor}</span>
          <select
            value={vendorFilter ?? ''}
            onChange={(e) =>
              router.push(e.target.value ? `/inventory/receiving?vendor=${e.target.value}` : '/inventory/receiving')
            }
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

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary">{tr.none}</p>
        ) : (
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-background">
              <tr className="text-left">
                <th className={`${LABEL} px-4 py-2`}>{tr.colNumber}</th>
                <th className={`${LABEL} px-4 py-2`}>{tr.colDate}</th>
                <th className={`${LABEL} px-4 py-2`}>{tr.colVendor}</th>
                <th className={`${LABEL} px-4 py-2`}>{tr.colInvoice}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{tr.colItems}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{tr.colTotal}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-border hover:bg-background">
                  <td className="px-4 py-2">
                    <Link href={`/inventory/receiving/${r.id}`} className="font-mono font-bold text-blue hover:underline">
                      {r.receipt_number}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-text-secondary">{r.received_on}</td>
                  <td className="px-4 py-2 font-semibold text-foreground">{r.vendor}</td>
                  <td className="px-4 py-2">{r.invoice_number ?? '—'}</td>
                  <td className="px-4 py-2 text-right font-mono">{r.item_count}</td>
                  <td className="px-4 py-2 text-right font-mono">{formatMoney(r.total_cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
