'use client'

import { useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ChatCircleText, NotePencil, PhoneCall } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { ContactFacts } from '@/lib/clienteling/contact-server'
import type { MessageChannelChoice } from '@/lib/clienteling/messages'
import { LogTouchForm } from './LogTouchForm'
import { SendMessageForm } from './SendMessageForm'

/** An open follow-up the viewer may act on, as the forms' "Mark a follow-up done" lists it. */
export type ContactFollowup = { id: string; title: string; assigned_to: string | null; rule_key: string | null; rule_vars: Record<string, string> | null }

/** What the page's address asked for: `?do=log|message&followup=<id>&channel=sms|email`. */
export type ContactStart = { form: 'log' | 'message' | null; followupId: string | null; channel: MessageChannelChoice | null }

type View = {
  form: 'log' | 'message' | null
  /** What the open form starts with: from the address, or nothing when a button of the card opened it. */
  followupId: string | null
  channel: MessageChannelChoice | null
  notice: string | null
  /** The address request this view already answered. */
  asked: string
  /** Goes up each time a form is opened, so it starts empty. */
  gen: number
}

const secondary =
  'inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background'

/**
 * The customer's Sales CRM page: log a call or visit, send a text or email.
 * It only draws what the page read: nothing is fetched or written until the
 * person presses Save or Send in one of its forms.
 */
export function CustomerContactCard({
  customerId,
  facts,
  followups,
  start,
  canManage,
}: {
  customerId: string
  facts: ContactFacts
  followups: ContactFollowup[]
  /** Checked on the server: the form to open and the follow-up to pick, from the page's address. */
  start: ContactStart
  /** 'clienteling.manage' */
  canManage: boolean
}) {
  const { t } = useI18n()
  const k = t.clienteling.contact
  const router = useRouter()
  const pathname = usePathname()
  const asked = `${start.form}:${start.followupId}:${start.channel}`
  const [view, setView] = useState<View>({
    form: start.form,
    followupId: start.followupId,
    channel: start.channel,
    notice: null,
    asked,
    gen: 0,
  })
  if (view.asked !== asked) {
    // The address changed. A follow-up row's Log / Message opens that form,
    // fresh; an address that asks for nothing leaves the card as it is.
    setView(
      start.form
        ? { form: start.form, followupId: start.followupId, channel: start.channel, notice: null, asked, gen: view.gen + 1 }
        : { ...view, asked },
    )
  }
  // A follow-up from the address is offered only when it is one this person may act on.
  const startFollowupId = followups.some((f) => f.id === view.followupId) ? view.followupId : null

  const open = (which: 'log' | 'message') =>
    setView((v) => ({ ...v, form: which, followupId: null, channel: null, notice: null, gen: v.gen + 1 }))
  /**
   * Closes the form. When the address opened it, `do`, `followup` and
   * `channel` come off the address — the same row's button then opens the
   * form again, and a reload does not. That also reloads the page's data;
   * otherwise `reload` asks for it.
   */
  const close = (notice: string | null, reload: boolean) => {
    setView((v) => ({ ...v, form: null, notice }))
    if (start.form !== null) router.replace(pathname, { scroll: false })
    else if (reload) router.refresh()
  }
  const finished = (message: string) => close(message, true)
  const cancelled = () => close(null, false)

  return (
    <section id="crm-contact" className="scroll-mt-24 rounded-xl border border-border bg-card p-5">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-navy">
        <PhoneCall size={16} weight="bold" />
        {k.title}
      </h3>
      {view.notice ? (
        <p role="status" className="mb-3 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-sm text-foreground">
          {view.notice}
        </p>
      ) : null}
      {view.form === null ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secondary} onClick={() => open('log')}>
            <NotePencil size={14} weight="bold" />
            {k.logButton}
          </button>
          <button type="button" className={secondary} onClick={() => open('message')}>
            <ChatCircleText size={14} weight="bold" />
            {k.messageButton}
          </button>
        </div>
      ) : view.form === 'log' ? (
        <LogTouchForm
          key={view.gen}
          customerId={customerId}
          followups={followups}
          startFollowupId={startFollowupId}
          onDone={finished}
          onCancel={cancelled}
        />
      ) : (
        <SendMessageForm
          key={view.gen}
          customerId={customerId}
          facts={facts}
          followups={followups}
          startFollowupId={startFollowupId}
          startChannel={view.channel}
          canManage={canManage}
          onDone={finished}
          onCancel={cancelled}
        />
      )}
    </section>
  )
}
