'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { PhoneIncoming, PhoneOutgoing, PhoneX } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { PhoneCallRow } from '@/lib/voice/calls-server'
import { OUTLINE_BTN } from '@/lib/ui/ledger'
import { CallButton } from '@/components/phone/CallButton'
import { setCallHandledAction } from './actions'

/** Messaging > Calls (patches/0317; RingCentral calls too, patches/0324). */
export default function CallsContent({ calls, view, ai, aiNumber }: { calls: PhoneCallRow[] | null; view: 'open' | 'all'; ai: boolean; aiNumber: string | null }) {
  const { t } = useI18n()
  const x = t.phoneCalls
  return (
    <div className="max-w-4xl space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-navy">{x.title}</h1>
        <p className="mt-1 text-sm text-text-secondary">{x.subtitle}</p>
        {ai ? <p className="mt-2 text-sm text-foreground">{aiNumber ? x.aiNumber.replace('{number}', aiNumber) : x.noNumber}</p> : null}
      </header>
      {ai ? (
      <nav className="flex flex-wrap gap-2">
        {(['open', 'all'] as const).map((k) => (
          <Link
            key={k}
            href={k === 'open' ? '/calls' : '/calls?v=all'}
            aria-current={view === k ? 'page' : undefined}
            className={`rounded-xl border px-4 py-1.5 text-sm font-semibold ${view === k ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'}`}
          >
            {x.views[k]}
          </Link>
        ))}
      </nav>
      ) : null}
      {calls === null ? (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger/5 p-4 text-sm text-danger">{x.loadFailed}</p>
      ) : calls.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-6 text-sm text-muted">{view === 'open' ? x.noneOpen : x.none}</p>
      ) : (
        <ul className="space-y-3">
          {calls.map((c) => (
            <CallCard key={c.id} call={c} />
          ))}
        </ul>
      )}
    </div>
  )
}

function CallCard({ call }: { call: PhoneCallRow }) {
  const { t, lang } = useI18n()
  const x = t.phoneCalls
  const router = useRouter()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const number = call.direction === 'outbound' ? call.toNumber : call.fromNumber
  const who = call.customerName || call.callerName || number || x.unknownCaller
  const when = new Date(call.startedAt).toLocaleString(lang === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  const dur = call.durationS != null ? x.duration.replace('{m}', String(Math.floor(call.durationS / 60))).replace('{s}', String(call.durationS % 60)) : null
  const Icon = call.status === 'missed' ? PhoneX : call.direction === 'outbound' ? PhoneOutgoing : PhoneIncoming
  const toggle = () =>
    start(async () => {
      const r = await setCallHandledAction(call.id, !call.handledAt)
      setFailed(!r.ok)
      if (r.ok) router.refresh()
    })
  return (
    <li className="space-y-2 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <Icon size={20} className={`mt-0.5 shrink-0 ${call.status === 'missed' ? 'text-danger' : 'text-navy'}`} />
          <div>
            <p className="font-semibold text-foreground">
              {call.customerId ? (
                <Link href={`/customers/${call.customerId}`} className="text-blue hover:underline">
                  {who}
                </Link>
              ) : (
                who
              )}
              {call.customerId && call.callerName && call.callerName !== call.customerName ? <span className="ml-1 text-sm font-normal text-muted">({call.callerName})</span> : null}
            </p>
            <p className="text-xs text-muted">
              {[when, number && who !== number ? number : null, dur].filter(Boolean).join(' · ')}
              <span className="ml-2 rounded-md border border-border px-1.5 text-[11px] font-semibold text-text-secondary">{x.sources[call.source]}</span>
              {call.status === 'missed' ? <span className="ml-2 font-semibold text-danger">{x.missed}</span> : null}
              {call.status === 'ringing' ? <span className="ml-2 font-semibold text-info">{x.ringing}</span> : null}
              {call.status === 'answered' ? <span className="ml-2 font-semibold text-success">{x.onCall}</span> : null}
              {call.escalated ? <span className="ml-2 font-semibold text-info">{x.transferred}</span> : null}
            </p>
          </div>
        </div>
        <CallButton phone={number} />
        {call.message ? (
          <button type="button" disabled={pending} onClick={toggle} className={OUTLINE_BTN}>
            {call.handledAt ? x.reopen : x.markHandled}
          </button>
        ) : null}
      </div>
      {failed ? <p role="alert" className="text-sm text-danger">{x.failed}</p> : null}
      {call.message ? (
        <div className={`rounded-md border p-3 text-sm ${call.handledAt ? 'border-border bg-background text-muted' : 'border-warning/40 bg-warning/10 text-foreground'}`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            {x.message}
            {call.handledAt ? <span className="ml-2 normal-case text-success">· {x.handled}</span> : null}
          </p>
          <p className="mt-1 whitespace-pre-wrap">{call.message}</p>
        </div>
      ) : null}
      {call.summary && call.summary !== call.message ? (
        <p className="text-sm text-foreground">
          <span className="font-semibold">{x.summary}:</span> {call.summary}
        </p>
      ) : null}
      {call.source === 'retell' && !call.analyzed && call.status !== 'missed' ? <p className="text-xs text-muted">{x.analyzing}</p> : null}
      {call.transcript ? (
        <div>
          <button type="button" onClick={() => setOpen(!open)} className="text-sm font-semibold text-blue hover:underline">
            {open ? x.hideTranscript : x.showTranscript}
          </button>
          {open ? <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-3 font-sans text-sm text-foreground">{call.transcript}</pre> : null}
        </div>
      ) : null}
    </li>
  )
}
