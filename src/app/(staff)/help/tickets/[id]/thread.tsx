'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { TicketThread } from '@/components/help/TicketThread'
import type { TicketThread as Thread } from '@/lib/help/tickets-server'
import { attachMyTicketAction, replyMyTicketAction } from '../../actions'

export default function ReporterThread({ thread, justRead }: { thread: Thread; justRead: boolean }) {
  const { t } = useI18n()
  const router = useRouter()
  // The staff frame (banner, menu dot) is kept between pages: redraw it once
  // now that the answer is read.
  useEffect(() => {
    if (justRead) router.refresh()
  }, [justRead, router])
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
