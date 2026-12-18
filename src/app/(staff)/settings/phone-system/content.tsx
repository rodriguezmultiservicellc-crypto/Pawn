'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import type { PhoneSystemResult, PhoneSystemView } from '@/lib/ringcentral/server'
import { removePhoneSystemAction, savePhoneSystemAction, setCallLoggingAction, testPhoneSystemAction } from './actions'

/** Settings → Phone system (patches/0324): the store's RingCentral account. */
export default function PhoneSystemContent({ view }: { view: PhoneSystemView }) {
  const { t, lang } = useI18n()
  const p = t.phoneSystem
  const router = useRouter()
  const [pending, start] = useTransition()
  const [clientId, setClientId] = useState(view.clientId ?? '')
  const [secret, setSecret] = useState('')
  const [jwt, setJwt] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const configured = !!view.clientId && view.secretSet && view.jwtSet
  const run = (fn: () => Promise<PhoneSystemResult>, okText: (r: Extract<PhoneSystemResult, { ok: true }>) => string) =>
    start(async () => {
      setMsg(null)
      const r = await fn()
      if (r.ok) {
        setSecret('')
        setJwt('')
        setMsg({ ok: true, text: okText(r) })
        router.refresh()
      } else {
        setMsg({ ok: false, text: p.errors[r.error] ?? p.errors.failed })
        router.refresh()
      }
    })

  const expires = view.loggingExpiresAt ? new Date(view.loggingExpiresAt).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { dateStyle: 'medium' }) : null

  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} /> {t.nav.settings}
      </Link>
      <header>
        <h1 className="font-display text-2xl font-bold text-navy">{p.title}</h1>
        <p className="mt-1 text-sm text-text-secondary">{p.subtitle}</p>
      </header>

      {msg ? (
        <p role={msg.ok ? 'status' : 'alert'} className={`rounded-xl border p-3 text-sm ${msg.ok ? 'border-success/30 bg-success/5 text-success' : 'border-danger/30 bg-danger/5 text-danger'}`}>
          {msg.text}
        </p>
      ) : null}

      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <div>
          <h2 className="text-base font-semibold text-foreground">{p.account}</h2>
          <p className="mt-1 text-xs text-muted">{p.accountHelp}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-text-secondary">
            {p.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
        <p className="text-sm text-foreground">
          {view.identity ? p.connectedAs.replace('{who}', view.identity) : configured ? p.notChecked : p.notConnected}
        </p>
        <label className="block">
          <span className={LABEL}>{p.clientId}</span>
          <input value={clientId} onChange={(e) => setClientId(e.target.value)} className={`${INPUT} mt-1 font-mono`} autoComplete="off" spellCheck={false} />
        </label>
        <label className="block">
          <span className={LABEL}>{p.clientSecret}</span>
          <input
            type="password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder={view.secretSet ? p.keepHint : ''}
            className={`${INPUT} mt-1 font-mono`}
            autoComplete="new-password"
          />
        </label>
        <label className="block">
          <span className={LABEL}>{p.jwt}</span>
          <textarea
            value={jwt}
            onChange={(e) => setJwt(e.target.value)}
            placeholder={view.jwtSet ? p.keepHint : ''}
            rows={3}
            className="mt-1 block w-full rounded-md border border-border bg-card p-3 font-mono text-xs text-foreground outline-none focus:border-blue"
            autoComplete="off"
            spellCheck={false}
          />
          <span className="mt-1 block text-xs text-muted">{p.jwtHelp}</span>
        </label>
        {view.loggingOn ? <p className="text-xs text-muted">{p.loggingLocksCreds}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={pending || view.loggingOn || !clientId.trim() || (!view.secretSet && !secret.trim()) || (!view.jwtSet && !jwt.trim())}
            onClick={() => run(() => savePhoneSystemAction({ clientId, clientSecret: secret, jwt }), (r) => p.savedAs.replace('{who}', r.identity ?? ''))}
            className={`${PRIMARY_BTN} h-11`}
          >
            {p.save}
          </button>
          {configured ? (
            <button type="button" disabled={pending} onClick={() => run(testPhoneSystemAction, (r) => p.connectedAs.replace('{who}', r.identity ?? ''))} className={OUTLINE_BTN}>
              {p.test}
            </button>
          ) : null}
          {configured && !view.loggingOn ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (window.confirm(p.removeConfirm)) run(removePhoneSystemAction, () => p.removed)
              }}
              className={OUTLINE_BTN}
            >
              {p.remove}
            </button>
          ) : null}
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">{p.logging}</h2>
          <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${view.loggingOn ? 'border-success/40 bg-success/10 text-success' : 'border-border text-muted'}`}>
            {view.loggingOn ? p.on : p.off}
          </span>
        </div>
        <p className="text-sm text-text-secondary">{p.loggingHelp}</p>
        {view.loggingOn && expires ? <p className="text-xs text-muted">{p.loggingUntil.replace('{date}', expires)}</p> : null}
        {!configured ? <p className="text-xs text-muted">{p.loggingNeedsAccount}</p> : null}
        <div className="flex flex-wrap gap-2">
          {view.loggingOn ? (
            <>
              <button type="button" disabled={pending} onClick={() => run(() => setCallLoggingAction(true), () => p.loggingOnDone)} className={OUTLINE_BTN}>
                {p.loggingRenew}
              </button>
              <button type="button" disabled={pending} onClick={() => run(() => setCallLoggingAction(false), () => p.loggingOffDone)} className={OUTLINE_BTN}>
                {p.loggingTurnOff}
              </button>
            </>
          ) : (
            <button type="button" disabled={pending || !configured} onClick={() => run(() => setCallLoggingAction(true), () => p.loggingOnDone)} className={`${PRIMARY_BTN} h-11`}>
              {p.loggingTurnOn}
            </button>
          )}
        </div>
      </section>

      <section className="space-y-2 rounded-xl border border-border bg-card p-5">
        <h2 className="text-base font-semibold text-foreground">{p.softphone}</h2>
        <p className="text-sm text-text-secondary">{p.softphoneHelp}</p>
      </section>
    </div>
  )
}
