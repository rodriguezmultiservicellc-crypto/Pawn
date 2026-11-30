'use client'

import { useEffect, useState, useTransition } from 'react'
import { ChatText, CheckCircle, Prohibit } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { getTextConsentAction, setTextConsentAction } from '@/app/(staff)/message-actions'
import { CONSENT_SOURCES, type ConsentSource } from '@/lib/comms/message-roles'
import type { TextConsentProps } from './MessagesPanel'

/**
 * Under the customer picker on New pawn ticket (Eddy, 2026-11-30): asks
 * whether the picked customer agrees to receive texts, and records the
 * answer with one tap (customer_text_consent_set, patches/0142). Nothing is
 * asked of a customer with no phone on file. Never blocks the ticket.
 */
export function TextConsentAsk({ customerId }: { customerId: string | null }) {
  const { t } = useI18n()
  const tm = t.messages
  const [state, setState] = useState<{ id: string; c: TextConsentProps | null } | null>(null)
  const [changing, setChanging] = useState(false)
  const [source, setSource] = useState<ConsentSource>('verbal')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    if (!customerId) return
    let live = true
    void getTextConsentAction(customerId).then(
      (c) => live && setState({ id: customerId, c }),
      () => live && setState({ id: customerId, c: null }),
    )
    return () => {
      live = false
    }
  }, [customerId])

  if (!customerId) return null
  const consent = state?.id === customerId ? state.c : null
  if (!consent || !consent.hasPhone) return null

  function answer(value: 'yes' | 'no') {
    if (!customerId) return
    setError(null)
    start(async () => {
      const res = await setTextConsentAction({ customerId, consent: value, source })
      if (!res.ok) {
        setError(tm.errors[res.error])
        return
      }
      setState({ id: customerId, c: { ...consent!, value, source, at: new Date().toISOString() } })
      setChanging(false)
    })
  }

  if (consent.value !== 'not_asked' && !changing) {
    return (
      <p className={`inline-flex items-center gap-1.5 text-xs font-semibold ${consent.value === 'yes' ? 'text-success' : 'text-text-secondary'}`}>
        {consent.value === 'yes' ? <CheckCircle size={14} weight="bold" /> : <Prohibit size={14} weight="bold" />}
        {consent.value === 'yes' ? tm.askAgreed : tm.askDeclined}
        <button type="button" onClick={() => setChanging(true)} className="ml-1 font-semibold text-blue hover:underline">
          {tm.askChange}
        </button>
      </p>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 text-sm">
      <ChatText size={18} weight="bold" className="shrink-0 text-warning" />
      <p className="min-w-56 flex-1 font-semibold text-foreground">{tm.askQuestion}</p>
      <select
        aria-label={tm.howLabel}
        value={source}
        onChange={(e) => setSource(e.target.value as ConsentSource)}
        className={`${INPUT} h-10 w-auto`}
      >
        {CONSENT_SOURCES.map((s) => (
          <option key={s} value={s}>
            {tm.sources[s]}
          </option>
        ))}
      </select>
      <button type="button" disabled={pending} onClick={() => answer('yes')} className={`${PRIMARY_BTN} h-10`}>
        {tm.answerYes}
      </button>
      <button type="button" disabled={pending} onClick={() => answer('no')} className={`${OUTLINE_BTN} h-10`}>
        {tm.answerNo}
      </button>
      {error ? <p className="w-full text-sm text-danger">{error}</p> : null}
    </div>
  )
}
