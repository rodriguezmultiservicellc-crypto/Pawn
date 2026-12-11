'use client'

import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { STATUS_CHIP, ticketRef, type TicketSeverity, type TicketStatus } from '@/lib/help/tickets'
import { FOCUS } from '@/lib/ui/ledger'

export type Filter = TicketStatus | 'active' | 'all'
const FILTERS: ReadonlyArray<Filter> = ['active', 'open', 'in_progress', 'resolved', 'closed', 'all']

type Row = {
  id: string
  ref: number
  subject: string
  shop: string
  reporter: string
  severity: TicketSeverity
  status: TicketStatus
  admin_unread: boolean
  last_activity_at: string
}

export default function AdminTicketsContent({ filter, rows }: { filter: Filter; rows: Row[] }) {
  const { t } = useI18n()
  const a = t.adminTickets
  const timeZone = useShopTimeZone()
  const TH = 'px-4 py-3 text-left text-xs font-semibold uppercase tracking-[0.08em] text-muted'

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{a.title}</h1>
        <p className="mt-1 text-sm text-muted">{a.subtitle}</p>
      </header>
      <nav className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={f === 'active' ? '/admin/tickets' : `/admin/tickets?status=${f}`}
            aria-current={filter === f ? 'page' : undefined}
            className={`inline-flex h-9 items-center rounded-full border px-3 text-sm font-semibold ${
              filter === f ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:border-blue'
            } ${FOCUS}`}
          >
            {a.filters[f]}
          </Link>
        ))}
      </nav>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead className="bg-background">
            <tr className="border-b border-border">
              <th className={`${TH} w-16`}>{a.cols.ref}</th>
              <th className={TH}>{a.cols.subject}</th>
              <th className={TH}>{a.cols.shop}</th>
              <th className={TH}>{a.cols.reporter}</th>
              <th className={TH}>{a.cols.severity}</th>
              <th className={TH}>{a.cols.status}</th>
              <th className={TH}>{a.cols.activity}</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted">
                  {a.none}
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-b-0 hover:bg-background">
                  <td className="px-4 py-3 font-mono text-muted">{ticketRef(r.ref)}</td>
                  <td className="px-4 py-3">
                    <Link href={`/admin/tickets/${r.id}`} className="font-semibold text-blue hover:underline">
                      {r.subject}
                    </Link>
                    {r.admin_unread ? (
                      <span className="ml-2 rounded-full bg-gold px-2 py-0.5 text-[11px] font-bold text-navy">{a.unread}</span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-foreground">{r.shop}</td>
                  <td className="px-4 py-3 text-foreground">{r.reporter}</td>
                  <td className={`px-4 py-3 ${r.severity === 'high' ? 'font-semibold text-danger' : 'text-foreground'}`}>
                    {t.help.report.severities[r.severity]}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CHIP[r.status]}`}>
                      {t.help.status[r.status]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted">{shortDateTime(r.last_activity_at, timeZone)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
