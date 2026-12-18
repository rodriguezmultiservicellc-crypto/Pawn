'use client'

import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { LABEL } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { sendoutDue } from '@/lib/repair/sendout'
import type { OpenSendoutRow } from '@/lib/repair/sendout-server'

/** Everything at a workshop now, late ones in red (patches/0331). Shared by
 *  Repair → At workshops and Repair → Workshops. */
export function OpenSendoutsTable({ open, today }: { open: OpenSendoutRow[]; today: string }) {
  const { t } = useI18n()
  const x = t.sendout.page
  return (
    <section className="overflow-x-auto rounded-xl border border-border bg-card">
      <h2 className="px-4 pt-3 font-semibold text-foreground">{x.outTitle}</h2>
      {open.length === 0 ? (
        <p className="px-4 py-4 text-sm text-text-secondary">{x.outNone}</p>
      ) : (
        <table className="mt-2 w-full min-w-[820px] text-sm">
          <thead className="bg-background">
            <tr className="text-left">
              {[x.colEnvelope, x.colTicket, x.colNumber, x.colWorkshop, x.colItems, x.colSent, x.colBack].map((h) => (
                <th key={h} className={`${LABEL} px-4 py-2`}>
                  {h}
                </th>
              ))}
              <th className={`${LABEL} px-4 py-2 text-right`}>{x.colQuote}</th>
            </tr>
          </thead>
          <tbody>
            {open.map((r) => {
              const late = sendoutDue(r.expectedBack, today) === 'late'
              return (
                <tr key={r.id} className="border-t border-border hover:bg-background">
                  <td className="px-4 py-2 font-mono text-lg font-bold">{r.trackingNumber ?? '—'}</td>
                  <td className="px-4 py-2">
                    <Link href={`/repair/${r.ticketId}`} className="font-mono font-bold text-blue hover:underline">
                      {r.ticketNumber}
                    </Link>
                  </td>
                  <td className="px-4 py-2 font-mono">{r.number}</td>
                  <td className="px-4 py-2 font-semibold text-foreground">
                    {r.vendor}
                    {r.partnerStatus ? <span className="ml-2 text-xs font-normal text-text-secondary">{t.repairPartners.statuses[r.partnerStatus]}</span> : null}
                  </td>
                  <td className="px-4 py-2">{r.itemCount}</td>
                  <td className="px-4 py-2 text-text-secondary">{r.sentAt.slice(0, 10)}</td>
                  <td className={`px-4 py-2 ${late ? 'font-semibold text-danger' : ''}`}>
                    {r.expectedBack ?? '—'}
                    {late ? ` · ${t.sendout.late}` : ''}
                  </td>
                  <td className="px-4 py-2 text-right font-mono">{r.quote != null ? formatMoney(r.quote) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}
