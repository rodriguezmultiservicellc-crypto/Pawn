'use client'

import Link from 'next/link'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { TicketThread } from '@/components/help/TicketThread'
import type { TicketThread as Thread } from '@/lib/help/tickets-server'
import { attachMyTicketAction, replyMyTicketAction } from '../../actions'

export default function ReporterThread({ thread }: { thread: Thread }) {
  const { t } = useI18n()
  const errorText = (code: string) => (t.help.errors as Record<string, string>)[code] ?? t.help.errors.generic
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/help?tab=report" className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-foreground">
        <ArrowLeft size={14} /> {t.help.thread.back}
      </Link>
      <TicketThread
        thread={thread}
        viewer="reporter"
        reply={(body) => replyMyTicketAction(thread.ticket.id, body)}
        attach={(messageId, form) => attachMyTicketAction(thread.ticket.id, messageId, form)}
        errorText={errorText}
      />
    </div>
  )
}
