'use client'

import { Fragment, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CaretDown, CaretRight, ChatText } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { setAutoMessagesAction, setTextConsentAction } from '@/app/(staff)/message-actions'
import { CONSENT_SOURCES, type ConsentSource } from '@/lib/comms/message-roles'
import type { HoldTarget } from '@/lib/comms/holds-kind'
import type { MessageChannel, MessageKind, TextConsent } from '@/types/database-aliases'

/**
 * Messages on one pawn ticket / repair ticket / layaway (patches/0142):
 * the customer's answer about texts, the stop on automatic messages, and
 * every message sent about this transaction. Data: loadMessagesPanel().
 */

export type MessagesPanelProps = {
  target: HoldTarget
  customerId: string
  messages: Array<{
    id: string
    created_at: string
    kind: MessageKind
    channel: MessageChannel
    status: 'queued' | 'sent' | 'delivered' | 'failed' | 'opted_out'
    to_address: string
    body: string
    error: string | null
  }>
  hold: { reason: string | null; held_at: string; held_by: string | null } | null
  /** An imported pawn ticket held until cutover (patches/0182). */
  importHold?: boolean
  consent: TextConsentProps
  canStop: boolean
  canRecordConsent: boolean
  /** Inside a collapsed row (the layaway page): no card, no title. */
  bare?: boolean
}

export type TextConsentProps = {
  value: TextConsent
  at: string | null
  source: string | null
  by: string | null
  hasPhone: boolean
}

export function useStamp() {
  const { lang } = useI18n()
  // The shop's timezone, not the machine's: the server (UTC) and the
  // browser must print the same text (React #418).
  const timeZone = useShopTimeZone()
  return (iso: string) =>
    new Date(iso).toLocaleString(lang === 'es' ? 'es-US' : 'en-US', { dateStyle: 'short', timeStyle: 'short', timeZone })
}

const CONSENT_TONE: Record<TextConsent, string> = {
  yes: 'border-success/40 bg-success/10 text-success',
  no: 'border-danger/40 bg-danger/10 text-danger',
  not_asked: 'border-warning/40 bg-warning/10 text-warning',
}

const STATUS_TONE: Record<MessagesPanelProps['messages'][number]['status'], string> = {
  queued: 'text-info',
  sent: 'text-success',
  delivered: 'text-success',
  failed: 'text-danger',
  opted_out: 'text-danger',
}

/** The customer's answer about texts + "Record answer". Used on the
 *  Messages panel and on the customer page. */
export function TextConsentRow({
  customerId,
  consent,
  canRecord,
}: {
  customerId: string
  consent: TextConsentProps
  canRecord: boolean
}) {
  const { t } = useI18n()
  const tm = t.messages
  const stamp = useStamp()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [answer, setAnswer] = useState<'yes' | 'no'>('yes')
  const [source, setSource] = useState<ConsentSource>('verbal')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const detail = [
    consent.source ? (tm.sources as Record<string, string>)[consent.source] ?? consent.source : null,
    consent.at ? stamp(consent.at) : null,
    consent.by,
  ]
    .filter(Boolean)
    .join(' · ')

  function save() {
    setError(null)
    start(async () => {
      const res = await setTextConsentAction({ customerId, consent: answer, source, note: note || undefined })
      if (!res.ok) {
        setError(tm.errors[res.error])
        return
      }
      setOpen(false)
      setNote('')
      router.refresh()
    })
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className={LABEL}>{tm.consentLabel}</span>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${CONSENT_TONE[consent.value]}`}>
          {tm.consent[consent.value]}
        </span>
        {detail ? <span className="text-sm text-text-secondary">{detail}</span> : null}
        {canRecord && !open ? (
          <button type="button" onClick={() => setOpen(true)} className={`${OUTLINE_BTN} h-9 px-3`}>
            {tm.record}
          </button>
        ) : null}
      </div>
      {consent.value !== 'yes' ? (
        <p className="text-sm text-text-secondary">
          {consent.value === 'no' ? tm.consentNoHelp : tm.consentNotAskedHelp}
        </p>
      ) : null}

      {open ? (
        <div className="space-y-3 rounded-xl border border-border bg-background p-3">
          <p className="text-sm font-semibold text-foreground">{tm.recordTitle}</p>
          {!consent.hasPhone ? <p className="text-sm text-warning">{tm.errors.no_phone}</p> : null}
          <div className="flex flex-wrap gap-2" role="radiogroup">
            {(['yes', 'no'] as const).map((a) => (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={answer === a}
                onClick={() => setAnswer(a)}
                className={`inline-flex h-11 items-center rounded-md border px-4 text-sm font-semibold ${
                  answer === a ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'
                }`}
              >
                {a === 'yes' ? tm.answerYes : tm.answerNo}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={`block ${LABEL}`}>{tm.howLabel}</span>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as ConsentSource)}
                className={`${INPUT} mt-1`}
              >
                {CONSENT_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {tm.sources[s]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={`block ${LABEL}`}>{tm.noteLabel}</span>
              <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={`${INPUT} mt-1`} />
            </label>
          </div>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={`${OUTLINE_BTN} h-10`}>
              {t.common.cancel}
            </button>
            <button type="button" disabled={pending} onClick={save} className={`${PRIMARY_BTN} h-10`}>
              {pending ? t.common.saving : t.common.save}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** Customer page: the answer about texts + every answer recorded. */
export function CustomerTextConsentPanel({
  customerId,
  consent,
  history,
  canRecord,
}: {
  customerId: string
  consent: TextConsentProps
  history: Array<{
    id: string
    consent: TextConsent
    source: string
    note: string | null
    by: string | null
    created_at: string
  }>
  canRecord: boolean
}) {
  const { t } = useI18n()
  const tm = t.messages
  const stamp = useStamp()
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card px-4 py-3">
      <TextConsentRow customerId={customerId} consent={consent} canRecord={canRecord} />
      <div>
        <div className={LABEL}>{tm.history}</div>
        {history.length === 0 ? (
          <p className="mt-1 text-sm text-text-secondary">{tm.historyNone}</p>
        ) : (
          <ul className="mt-1 divide-y divide-border text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap gap-x-3 py-1.5">
                <span className="text-text-secondary">{stamp(h.created_at)}</span>
                <span className="font-semibold text-foreground">{tm.consent[h.consent]}</span>
                <span>{(tm.sources as Record<string, string>)[h.source] ?? h.source}</span>
                {h.by ? <span className="text-text-secondary">{h.by}</span> : null}
                {h.note ? <span className="text-text-secondary">“{h.note}”</span> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

export function MessagesPanel({
  target,
  customerId,
  messages,
  hold,
  importHold = false,
  consent,
  canStop,
  canRecordConsent,
  bare = false,
}: MessagesPanelProps) {
  const { t } = useI18n()
  const tm = t.messages
  const stamp = useStamp()
  const router = useRouter()
  const [stopping, setStopping] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [openRow, setOpenRow] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function setStop(stop: boolean) {
    setError(null)
    start(async () => {
      const res = await setAutoMessagesAction({ kind: target.kind, id: target.id, stop, reason: reason || undefined })
      if (!res.ok) {
        setError(tm.errors[res.error])
        return
      }
      setStopping(false)
      setReason('')
      router.refresh()
    })
  }

  const channelLabel: Record<MessageChannel, string> = {
    sms: t.comms.channelSms,
    whatsapp: t.comms.channelWhatsapp,
    email: t.comms.channelEmail,
  }

  return (
    <section className={bare ? '' : 'rounded-xl border border-border bg-card'}>
      {bare ? null : (
        <h2 className="flex items-center gap-2 border-b border-border px-4 py-3 text-base font-bold text-foreground">
          <ChatText size={18} weight="bold" />
          {tm.title}
        </h2>
      )}

      <div className="space-y-4 border-b border-border px-4 py-3">
        <TextConsentRow customerId={customerId} consent={consent} canRecord={canRecordConsent} />

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <span className={LABEL}>{tm.autoLabel}</span>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                hold || importHold ? 'border-danger/40 bg-danger/10 text-danger' : 'border-success/40 bg-success/10 text-success'
              }`}
            >
              {hold || importHold ? tm.autoOff : tm.autoOn}
            </span>
            {hold ? (
              <span className="text-sm text-text-secondary">
                {[stamp(hold.held_at), hold.held_by, hold.reason].filter(Boolean).join(' · ')}
              </span>
            ) : null}
            {canStop && hold ? (
              <button type="button" disabled={pending} onClick={() => setStop(false)} className={`${OUTLINE_BTN} h-9 px-3`}>
                {tm.resume}
              </button>
            ) : null}
            {canStop && !hold && !stopping ? (
              <button type="button" onClick={() => setStopping(true)} className={`${OUTLINE_BTN} h-9 px-3`}>
                {tm.stop}
              </button>
            ) : null}
          </div>
          <p className="text-sm text-text-secondary">{hold ? tm.autoOffHelp : importHold ? tm.importHeld : tm.autoOnHelp}</p>
          {stopping ? (
            <div className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-background p-3">
              <label className="block min-w-64 flex-1">
                <span className={`block ${LABEL}`}>{tm.reasonLabel}</span>
                <input
                  value={reason}
                  maxLength={500}
                  onChange={(e) => setReason(e.target.value)}
                  className={`${INPUT} mt-1`}
                />
              </label>
              <button type="button" onClick={() => setStopping(false)} className={`${OUTLINE_BTN} h-11`}>
                {t.common.cancel}
              </button>
              <button type="button" disabled={pending} onClick={() => setStop(true)} className={`${PRIMARY_BTN} h-11`}>
                {tm.stopConfirm}
              </button>
            </div>
          ) : null}
          {error ? <p className="text-sm text-danger">{error}</p> : null}
        </div>
      </div>

      {messages.length === 0 ? (
        <p className="px-4 py-3 text-sm text-text-secondary">{tm.none}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="text-left">
                <th className="w-8 px-2 py-1.5" />
                <th className={`${LABEL} px-3 py-1.5`}>{tm.colDate}</th>
                <th className={`${LABEL} px-3 py-1.5`}>{tm.colMessage}</th>
                <th className={`${LABEL} px-3 py-1.5`}>{tm.colChannel}</th>
                <th className={`${LABEL} px-3 py-1.5`}>{tm.colTo}</th>
                <th className={`${LABEL} px-3 py-1.5`}>{tm.colStatus}</th>
              </tr>
            </thead>
            <tbody>
              {messages.map((m) => {
                const open = openRow === m.id
                return (
                  <Fragment key={m.id}>
                    <tr
                      className="cursor-pointer border-t border-border hover:bg-background"
                      onClick={() => setOpenRow(open ? null : m.id)}
                    >
                      <td className="px-2 py-2 text-muted">
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-label={tm.showText}
                          className="rounded p-0.5"
                          onClick={(e) => {
                            e.stopPropagation()
                            setOpenRow(open ? null : m.id)
                          }}
                        >
                          {open ? <CaretDown size={14} weight="bold" /> : <CaretRight size={14} weight="bold" />}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-text-secondary">{stamp(m.created_at)}</td>
                      <td className="px-3 py-2 font-semibold text-foreground">{t.comms.kindLabels[m.kind] ?? m.kind}</td>
                      <td className="px-3 py-2">{channelLabel[m.channel]}</td>
                      <td className="px-3 py-2 font-mono">{m.to_address}</td>
                      <td className={`px-3 py-2 font-semibold ${STATUS_TONE[m.status]}`}>{tm.status[m.status]}</td>
                    </tr>
                    {open ? (
                      <tr className="bg-background">
                        <td />
                        <td colSpan={5} className="px-3 pb-3 pt-1">
                          <p className="whitespace-pre-wrap rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground">
                            {m.body}
                          </p>
                          {m.error ? <p className="mt-1 text-sm text-danger">{m.error}</p> : null}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
