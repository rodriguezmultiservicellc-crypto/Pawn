'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { TicketThread } from '@/components/help/TicketThread'
import type { TicketThread as Thread } from '@/lib/help/tickets-server'
import { TICKET_STATUSES, type TicketStatus } from '@/lib/help/tickets'
import { INPUT, LABEL, OUTLINE_BTN } from '@/lib/ui/ledger'
import { adminAttachAction, adminReplyAction, adminSetStatusAction } from '../actions'

export default function AdminTicketThread({
  thread,
  shop,
  reporter,
  reporterEmail,
}: {
  thread: Thread
  shop: string
  reporter: string
  reporterEmail: string | null
}) {
  const { t } = useI18n()
  const a = t.adminTickets
  const h = t.help
  const router = useRouter()
  const [pending, start] = useTransition()
  const [status, setStatus] = useState<TicketStatus>(thread.ticket.status)
  const [note, setNote] = useState<string | null>(null)
  const errorText = (code: string) => (h.errors as Record<string, string>)[code] ?? h.errors.generic
  const tk = thread.ticket

  function saveStatus() {
    setNote(null)
    start(async () => {
      const res = await adminSetStatusAction(tk.id, status)
      setNote(res.ok ? a.saved : errorText(res.error))
      if (res.ok) router.refresh()
    })
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[1fr_280px]">
      <div className="space-y-4">
        <Link href="/admin/tickets" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-foreground">
          <ArrowLeft size={14} /> {a.back}
        </Link>
        <TicketThread
          thread={thread}
          viewer="admin"
          reply={(body) => adminReplyAction(tk.id, body)}
          attach={(messageId, form) => adminAttachAction(tk.id, messageId, form)}
          errorText={errorText}
        />
      </div>
      <aside className="space-y-4">
        <section className="space-y-3 rounded-xl border border-border bg-card p-4">
          <label className="block">
            <span className={`mb-1 block ${LABEL}`}>{a.status}</span>
            <select value={status} onChange={(e) => setStatus(e.target.value as TicketStatus)} className={INPUT}>
              {TICKET_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {h.status[s]}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={saveStatus} disabled={pending || status === tk.status} className={`${OUTLINE_BTN} w-full`}>
            {a.save}
          </button>
          {note ? <p className="text-xs text-muted">{note}</p> : null}
        </section>
        <section className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm">
          <h2 className={LABEL}>{h.thread.details}</h2>
          <p className="font-semibold text-foreground">{shop}</p>
          <p className="text-foreground">
            {reporter}
            {tk.reporter_role ? <span className="text-muted"> · {tk.reporter_role}</span> : null}
          </p>
          <p className="text-xs text-muted">
            {reporterEmail ? a.reporterEmail.replace('{email}', reporterEmail) : a.noEmail}
          </p>
          {tk.page_url ? (
            <p className="break-all text-xs">
              <span className="text-muted">{h.thread.page}: </span>
              <span className="font-mono">{tk.page_url}</span>
            </p>
          ) : null}
          {tk.app_version ? (
            <p className="text-xs">
              <span className="text-muted">{h.thread.version}: </span>
              <span className="font-mono">{tk.app_version.slice(0, 7)}</span>
            </p>
          ) : null}
          {tk.user_agent ? (
            <p className="break-words text-xs text-muted">
              {h.thread.device}: {tk.user_agent}
            </p>
          ) : null}
        </section>
      </aside>
    </div>
  )
}
