'use client'

import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useI18n } from '@/lib/i18n/context'
import { EMAIL_MAX, SUBJECT_MAX, TEXT_MAX, type MessageChannelChoice } from '@/lib/clienteling/messages'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'
import type { ContactFacts } from '@/lib/clienteling/contact-server'
import { sendClientMessageAction } from '@/app/(staff)/clienteling/contact-actions'
import type { ContactFollowup } from './CustomerContactCard'
import { useFollowupTitle } from './useFollowupTitle'

const input =
  'w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'
const label = 'block text-xs font-semibold text-text-secondary'
const primary =
  'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const secondary =
  'rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50'

type SendResult = Awaited<ReturnType<typeof sendClientMessageAction>>

/**
 * A text or an email the person types — often starting from one of the
 * store's ready-made messages. The server decides again whether it may go
 * (messageBlock, then rule 39 inside dispatchMessage); a channel that cannot
 * be used is shown disabled here with the reason, so the person calls instead.
 * Nothing is sent, read or written until Send is pressed.
 */
export function SendMessageForm({
  customerId,
  facts,
  followups,
  startFollowupId,
  startChannel,
  canManage,
  onDone,
  onCancel,
}: {
  customerId: string
  facts: ContactFacts
  /** The customer's OPEN follow-ups this person may act on. */
  followups: ContactFollowup[]
  startFollowupId: string | null
  /** The channel the address asked for (a "text" / "email" follow-up), or null. */
  startChannel: MessageChannelChoice | null
  /** 'clienteling.manage': shows the link to edit the ready-made messages. */
  canManage: boolean
  /** Called with what to tell the person once it went. The card closes the form and reloads the page's data. */
  onDone: (message: string) => void
  onCancel: () => void
}) {
  const { t } = useI18n()
  const titleOf = useFollowupTitle()
  const c = t.clienteling
  const k = c.contact
  const errors = c.errors as Record<string, string>
  const blocks = k.blocks as Record<string, string>
  const [pending, start] = useTransition()
  // One send at a time, even for two presses before the button is drawn disabled.
  const busy = useRef(false)
  const [error, setError] = useState<string | null>(null)

  const blockOf = (ch: MessageChannelChoice) => (ch === 'sms' ? facts.textBlock : facts.emailBlock)
  const usable = (ch: MessageChannelChoice) => blockOf(ch) === null
  // The person chooses the channel; nothing switches it for them. A channel
  // the address asked for that cannot be used starts with NOTHING chosen (its
  // reason shows on it). With none asked, the form starts on the one that can
  // be used — on neither when neither can.
  const [channel, setChannel] = useState<MessageChannelChoice | null>(() => {
    if (startChannel) return usable(startChannel) ? startChannel : null
    return usable('sms') ? 'sms' : usable('email') ? 'email' : null
  })
  const [snippetId, setSnippetId] = useState('')
  const [subject, setSubject] = useState(facts.defaultSubject)
  const [body, setBody] = useState('')
  const [followupId, setFollowupId] = useState(startFollowupId ?? '')

  // What the customer's record says now: a chosen channel may have become unusable since.
  const blocked = channel === null ? null : blockOf(channel)
  const max = channel === 'email' ? EMAIL_MAX : TEXT_MAX
  const tooLong = body.length > max
  const pickSnippet = (id: string) => {
    setSnippetId(id)
    const s = facts.snippets.find((x) => x.id === id)
    // "Write my own" leaves what is typed alone. A ready-made message longer
    // than this channel takes is put in WHOLE — never cut without a word: the
    // count turns red and Send stays off until the person shortens it.
    if (s) setBody(s.body)
  }
  const send = () => {
    if (busy.current || channel === null || blocked !== null) return
    busy.current = true
    start(async () => {
      const f = followups.find((x) => x.id === followupId) ?? null
      let r: SendResult
      try {
        r = await sendClientMessageAction({
          customerId,
          channel,
          subject,
          body,
          followupId: f?.id ?? null,
          // What this page shows: the server refuses when it changed hands since.
          expectedAssignedTo: f?.assigned_to ?? null,
        })
      } catch (e) {
        // The answer never arrived: the message may be with the customer.
        console.error('[clienteling] send message', e)
        r = { ok: false, error: 'send_unknown' }
      }
      if (!r.ok) {
        busy.current = false
        if (r.error === 'send_unknown') {
          // Nobody knows whether it went (the answer never arrived, or the
          // text / email service did not confirm), so never "Not sent". What
          // was typed stays; the timeline lists the message, marked "May have
          // been sent".
          setError(c.errors.send_unknown)
          window.dispatchEvent(new Event(TIMELINE_CHANGED))
          return
        }
        // A reason a customer cannot be written to first, then the other errors.
        const why = r.error === 'not_allowed' ? c.followups.notYours : blocks[r.error] ?? errors[r.error] ?? errors.failed
        setError(k.notSent.replace('{reason}', why))
        // A refusal by the text / email service — or a channel the store has
        // not set up — is on the timeline too (its message_log row).
        if (r.error === 'send_failed' || r.error === 'email_not_set_up' || r.error === 'text_not_set_up') {
          window.dispatchEvent(new Event(TIMELINE_CHANGED))
        }
        return
      }
      // It went: the lock stays on and the card closes this form, so the same words cannot go twice.
      setError(null)
      window.dispatchEvent(new Event(TIMELINE_CHANGED))
      const sent = r.channel === 'sms' ? k.sentText : k.sentEmail
      onDone(r.followup === 'still_open' ? `${sent} ${k.followupStillOpen}` : sent)
    })
  }

  const choice = (ch: MessageChannelChoice, name: string, address: string | null) => {
    const why = blockOf(ch)
    const picked = channel === ch
    return (
      <label
        className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${
          why ? 'cursor-not-allowed border-border bg-background' : picked ? 'cursor-pointer border-blue bg-blue/5' : 'cursor-pointer border-border bg-card'
        }`}
      >
        <input
          type="radio"
          name="crm-channel"
          className="mt-1"
          checked={picked}
          disabled={why !== null || pending}
          onChange={() => setChannel(ch)}
        />
        <span className="min-w-0">
          <span className={`font-semibold ${why ? 'text-muted' : 'text-foreground'}`}>{name}</span>
          {address ? <span className="ml-1 break-all text-xs text-text-secondary">{k.to.replace('{address}', address)}</span> : null}
          {why ? <span className="mt-0.5 block text-xs text-warning">{blocks[why]}</span> : null}
        </span>
      </label>
    )
  }

  return (
    <div className="space-y-3">
      {error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <fieldset>
        <legend className={label}>{k.channel}</legend>
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          {choice('sms', k.text, facts.phone)}
          {choice('email', k.email, facts.email)}
        </div>
      </fieldset>
      {channel === null && (usable('sms') || usable('email')) ? (
        <p className="text-xs text-text-secondary">{c.errors.bad_channel}</p>
      ) : null}

      {channel !== null ? (
        <>
          <p className="text-xs text-text-secondary">{k.languageNote.replace('{language}', k.languages[facts.language])}</p>

          {facts.snippets.length > 0 ? (
            <label className={label}>
              {k.readyMade}
              <select className={`${input} mt-1`} value={snippetId} onChange={(e) => pickSnippet(e.target.value)}>
                <option value="">{k.readyMadeNone}</option>
                {facts.snippets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p className="text-xs text-text-secondary">{k.noReadyMade}</p>
          )}
          {canManage ? (
            <p className="text-xs">
              <Link href="/settings/clienteling" className="text-blue hover:underline">
                {k.manageReadyMade}
              </Link>
            </p>
          ) : null}

          {channel === 'email' ? (
            <label className={label}>
              {k.subject}
              <input className={`${input} mt-1`} value={subject} maxLength={SUBJECT_MAX} onChange={(e) => setSubject(e.target.value)} />
            </label>
          ) : null}
          <label className={label}>
            {k.body}
            <textarea className={`${input} mt-1`} rows={5} maxLength={max} value={body} onChange={(e) => setBody(e.target.value)} />
            <span className={`mt-0.5 block text-right font-mono text-[11px] font-normal ${tooLong ? 'text-danger' : 'text-muted'}`}>
              {k.count.replace('{n}', String(body.length)).replace('{max}', String(max))}
            </span>
          </label>
          {channel === 'sms' ? (
            <p className="text-xs text-text-secondary">
              {facts.textEnding ? k.textEndingNote.replace('{ending}', facts.textEnding) : k.textEndingNoteNoPhone} {k.noReplies}
            </p>
          ) : (
            <p className="text-xs text-text-secondary">{k.emailEndingNote}</p>
          )}

          {followups.length > 0 ? (
            <label className={label}>
              {k.followup}
              <select className={`${input} mt-1`} value={followupId} onChange={(e) => setFollowupId(e.target.value)}>
                <option value="">{k.followupNone}</option>
                {followups.map((f) => (
                  <option key={f.id} value={f.id}>
                    {titleOf(f)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={primary}
          disabled={pending || channel === null || blocked !== null || tooLong || body.trim() === ''}
          onClick={send}
        >
          {pending ? k.sending : k.send}
        </button>
        <button type="button" className={secondary} disabled={pending} onClick={onCancel}>
          {k.cancel}
        </button>
      </div>
    </div>
  )
}
