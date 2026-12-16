'use client'

import Link from 'next/link'
import { ChatCircleDots } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { ticketRef } from '@/lib/help/tickets'

/**
 * "Sol Jewelry Suite answered your report" — on every staff page for the person who
 * filed it, until they open the answer (Eddy, 2026-12-10). Opening the report
 * clears it (loadMyTicket); there is no other way to dismiss it, so an answer
 * is never missed. Reports are private to whoever filed them, so the banner
 * is theirs only.
 */
export function TicketAnswerBanner({ answers }: { answers: Array<{ id: string; ref: number; subject: string }> }) {
  const { t } = useI18n()
  const b = t.help.answerBanner
  if (answers.length === 0) return null
  const [first, ...rest] = answers
  return (
    <div className="mb-4 flex items-start gap-3 rounded-xl border border-info/40 bg-info/10 p-4 print:hidden" role="status">
      <ChatCircleDots size={18} weight="bold" className="mt-0.5 shrink-0 text-info" />
      <div className="min-w-0 flex-1 text-sm text-foreground">
        <p className="font-semibold">{b.title.replace('{ref}', ticketRef(first.ref))}</p>
        <p className="truncate text-text-secondary">{first.subject}</p>
        {rest.length > 0 ? (
          <p className="mt-1 text-xs text-muted">
            {b.more.replace('{n}', String(rest.length))}{' '}
            <Link href="/help?tab=report" className="font-semibold text-blue hover:underline">
              {b.seeAll}
            </Link>
          </p>
        ) : null}
      </div>
      <Link
        href={`/help/tickets/${first.id}`}
        className="shrink-0 rounded-lg bg-info px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90"
      >
        {b.open}
      </Link>
    </div>
  )
}
