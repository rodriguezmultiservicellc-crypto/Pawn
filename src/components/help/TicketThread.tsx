'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { PaperPlaneTilt } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { acceptsReplies, STATUS_CHIP, ticketRef, type TicketStatus } from '@/lib/help/tickets'
import type { TicketThread as Thread } from '@/lib/help/tickets-server'
import { ScreenshotPicker, uploadScreenshots } from './ScreenshotPicker'
import { INPUT, PRIMARY_BTN } from '@/lib/ui/ledger'

type ActionErr = { ok: false; error: string }

/**
 * One problem report and its conversation — the reporter's page and Admin >
 * Tickets show the same thing (patches/0229). `viewer` says whose side
 * "You" is. Replies and pictures go through the actions the page passes.
 */
export function TicketThread({
  thread,
  viewer,
  reply,
  attach,
  errorText,
}: {
  thread: Thread
  viewer: 'reporter' | 'admin'
  reply: (body: string) => Promise<{ ok: true; messageId: string } | ActionErr>
  attach: (messageId: string | null, form: FormData) => Promise<{ ok: true } | ActionErr>
  errorText: (code: string) => string
}) {
  const { t } = useI18n()
  const h = t.help
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [body, setBody] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const { ticket, messages, attachments } = thread
  const status = ticket.status as TicketStatus
  const open = acceptsReplies(status)

  const picturesOf = (messageId: string | null) => attachments.filter((a) => a.message_id === messageId && a.url)
  const label = (kind: 'reporter' | 'admin') =>
    kind === viewer ? h.thread.you : kind === 'admin' ? h.thread.solPawn : h.thread.reporter

  function send() {
    setError(null)
    const text = body.trim() || (files.length > 0 ? h.thread.seeAttachment : '')
    if (!text) return
    start(async () => {
      const res = await reply(text)
      if (!res.ok) {
        setError(errorText(res.error))
        return
      }
      const failed = await uploadScreenshots(files, (fd) => attach(res.messageId, fd))
      if (failed) setError(errorText(failed))
      setBody('')
      setFiles([])
      router.refresh()
    })
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-card p-5">
        <div className="mb-1 flex items-start justify-between gap-3">
          <h1 className="font-display text-xl font-bold text-foreground">
            <span className="mr-2 font-mono text-base text-muted">{ticketRef(ticket.ref)}</span>
            {ticket.subject}
          </h1>
          <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CHIP[status]}`}>
            {h.status[status]}
          </span>
        </div>
        <p className="mb-4 text-xs text-muted">
          {h.report.categories[ticket.category]} · {h.report.severities[ticket.severity]} ·{' '}
          {shortDateTime(ticket.created_at, timeZone)}
          {ticket.source === 'assistant' ? <span className="ml-2 rounded-md bg-info/10 px-1.5 py-0.5 font-semibold text-info">{h.thread.byAssistant}</span> : null}
        </p>
        <p className="whitespace-pre-wrap text-sm text-foreground">{ticket.description}</p>
        <Pictures list={picturesOf(null)} />
        {/* What the assistant read off the screen when it filed this (patches/0338). */}
        {ticket.screen_text ? (
          <details className="mt-4 rounded-md border border-border bg-background p-3">
            <summary className="cursor-pointer text-sm font-semibold text-foreground">{h.thread.screenTitle}</summary>
            <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-text-secondary">{ticket.screen_text}</pre>
          </details>
        ) : null}
      </div>

      <ul className="space-y-3">
        {messages.map((m) => {
          const mine = m.author_kind === viewer
          return (
            <li key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${
                  m.author_kind === 'admin' ? 'bg-navy text-white' : 'bg-gold/15 text-foreground'
                }`}
              >
                <p className="mb-0.5 text-[11px] font-semibold opacity-70">
                  {label(m.author_kind)} · {shortDateTime(m.created_at, timeZone)}
                </p>
                <p className="whitespace-pre-wrap text-sm">{m.body}</p>
                <Pictures list={picturesOf(m.id)} />
              </div>
            </li>
          )
        })}
      </ul>

      {open ? (
        <div className="space-y-3 rounded-xl border border-border bg-card p-4">
          <label className="block text-xs font-semibold uppercase tracking-[0.08em] text-muted" htmlFor="ticket-reply">
            {h.thread.reply}
          </label>
          <textarea
            id="ticket-reply"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            maxLength={5000}
            placeholder={h.thread.replyPlaceholder}
            className={`${INPUT} h-auto min-h-[88px] py-2`}
          />
          <ScreenshotPicker files={files} onChange={setFiles} disabled={pending} />
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <button type="button" onClick={send} disabled={pending} className={`${PRIMARY_BTN} h-11`}>
            <PaperPlaneTilt size={14} weight="bold" />
            {pending ? h.thread.sending : h.thread.send}
          </button>
        </div>
      ) : (
        <p className="rounded-xl border border-border bg-background p-4 text-sm text-muted">{h.thread.closedNote}</p>
      )}
    </div>
  )
}

function Pictures({ list }: { list: ReadonlyArray<{ id: string; url: string | null }> }) {
  if (list.length === 0) return null
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {list.map((a) =>
        a.url ? (
          <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="block">
            {/* A signed link that expires in an hour: a plain img, not next/image. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={a.url} alt="" className="h-24 w-24 rounded-lg border border-border object-cover" />
          </a>
        ) : null,
      )}
    </div>
  )
}
