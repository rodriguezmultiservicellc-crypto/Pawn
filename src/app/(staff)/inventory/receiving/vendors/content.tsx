'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { ArrowLeft, Plus } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { VendorDialog } from '@/components/inventory/VendorDialog'
import type { Vendor } from '@/lib/inventory/receiving'
import { setVendorActiveAction } from '../actions'
import { formatMoney } from '@/lib/format/money'
import type { OwedSummary } from '@/lib/inventory/payables'

export default function VendorsContent({
  vendors: initial,
  owed,
}: {
  vendors: Vendor[]
  /** What is owed to each vendor (summarizeOwed). */
  owed: Record<string, OwedSummary>
}) {
  const { t } = useI18n()
  const tr = t.inventory.receiving
  const tv = tr.vendors
  const [vendors, setVendors] = useState(initial)
  const [editing, setEditing] = useState<Vendor | 'new' | null>(null)
  const [pending, start] = useTransition()

  function toggle(v: Vendor) {
    start(async () => {
      const r = await setVendorActiveAction(v.id, !v.is_active)
      if (r.ok) setVendors((vs) => vs.map((x) => (x.id === v.id ? { ...x, is_active: !v.is_active } : x)))
    })
  }

  return (
    <div className="space-y-5">
      <Link href="/inventory/receiving" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" />
        {tr.backToList}
      </Link>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{tv.title}</h1>
          <p className="mt-1 text-sm text-text-secondary">{tv.subtitle}</p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className={`${PRIMARY_BTN} h-11`}>
          <Plus size={16} weight="bold" />
          {tv.add}
        </button>
      </header>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        {vendors.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-secondary">{tv.empty}</p>
        ) : (
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-background">
              <tr className="text-left">
                <th className={`${LABEL} px-4 py-2`}>{tv.name}</th>
                <th className={`${LABEL} px-4 py-2`}>{tv.contact}</th>
                <th className={`${LABEL} px-4 py-2`}>{tv.phone}</th>
                <th className={`${LABEL} px-4 py-2`}>{tv.email}</th>
                <th className={`${LABEL} px-4 py-2 text-right`}>{tr.pay.colOwed}</th>
                <th className={`${LABEL} px-4 py-2`} />
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {vendors.map((v) => (
                <tr key={v.id} className={`border-t border-border ${v.is_active ? '' : 'opacity-60'}`}>
                  <td className="px-4 py-2">
                    <Link
                      href={`/inventory/receiving/vendors/${v.id}`}
                      className="font-semibold text-blue hover:underline"
                    >
                      {v.name}
                    </Link>
                    {v.notes ? <span className="block text-[12.5px] text-text-secondary">{v.notes}</span> : null}
                  </td>
                  <td className="px-4 py-2">{v.contact_name ?? '—'}</td>
                  <td className="px-4 py-2">{v.phone ?? '—'}</td>
                  <td className="px-4 py-2">{v.email ?? '—'}</td>
                  <td className="px-4 py-2 text-right font-mono">
                    {owed[v.id] ? (
                      <>
                        <span className="font-semibold text-foreground">{formatMoney(owed[v.id].owed)}</span>
                        {owed[v.id].overdue > 0 ? (
                          <span className="block text-xs text-danger">
                            {tr.pay.overdue}: {formatMoney(owed[v.id].overdue)}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-2">
                    <span className={v.is_active ? 'text-success' : 'text-muted'}>{v.is_active ? tv.active : tv.inactive}</span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-right">
                    <button type="button" onClick={() => setEditing(v)} className={`${OUTLINE_BTN} mr-2 h-9 px-3`}>
                      {tv.edit}
                    </button>
                    <button type="button" disabled={pending} onClick={() => toggle(v)} className={`${OUTLINE_BTN} h-9 px-3`}>
                      {v.is_active ? tv.deactivate : tv.activate}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {editing ? (
        <VendorDialog
          vendor={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setVendors((vs) =>
              [...vs.filter((x) => x.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)),
            )
            setEditing(null)
          }}
        />
      ) : null}
    </div>
  )
}
