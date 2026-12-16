'use client'

import { useState, useTransition } from 'react'
import { ChatText, CheckCircle, Copy, EnvelopeSimple, Globe, WhatsappLogo } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { customDomainRecords, dnsRecordLines } from '@/lib/store/custom-domain'
import { removeCustomDomainAction, setCustomDomainAction, verifyCustomDomainAction } from './actions'

export type DomainState = {
  domain: string | null
  token: string | null
  verified: boolean
  /** Signs the DNS steps sent to whoever runs the domain. */
  shopName: string
}

export function DomainCard({ state, canEdit }: { state: DomainState; canEdit: boolean }) {
  const { t } = useI18n()
  const d = t.storeSettings.domain
  const [input, setInput] = useState(state.domain ?? '')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [pending, start] = useTransition()

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: keyof typeof d.errors }>) => {
    setError(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) setError(d.errors[r.error])
    })
  }

  const btn = 'rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground hover:border-blue hover:text-blue disabled:opacity-50'
  const records = state.domain && state.token ? customDomainRecords(state.domain, state.token) : []
  const apex = records.some((r) => r.type === 'A')

  // The steps for whoever runs the domain (a web person, an agency): written
  // in English AND Spanish, opened in the shop's own email / Messages /
  // WhatsApp — Sol Jewelry Suite sends nothing and keeps no address.
  const steps = (() => {
    if (!state.domain || records.length === 0) return null
    const part = (dict: typeof en) => {
      const s = dict.storeSettings.domain
      return [
        s.shareBody.replace('{domain}', state.domain!).replace('{shop}', state.shopName),
        '',
        dnsRecordLines(records, s.hostLabel),
        ...(apex ? ['', s.apexNote] : []),
      ].join('\n')
    }
    return {
      subject: en.storeSettings.domain.shareSubject.replace('{domain}', state.domain),
      body: `${part(en)}\n\n— — —\n\n${part(es)}`,
    }
  })()

  const copy = async () => {
    if (!steps) return
    try {
      await navigator.clipboard.writeText(steps.body)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt(d.shareCopy, steps.body)
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Globe size={16} /> {d.title}
      </h2>
      <p className="text-xs text-muted">{d.help}</p>

      {state.domain && state.verified ? (
        <p className="flex items-center gap-2 text-sm text-success">
          <CheckCircle size={16} weight="fill" /> {d.verified.replace('{domain}', state.domain)}
        </p>
      ) : null}

      {state.domain && !state.verified && records.length > 0 ? (
        <div className="space-y-2 rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm text-foreground">
          <p>{d.pending}</p>
          {records.map((r) => (
            <p key={r.type} className="break-all font-mono text-xs">
              {r.type}  {r.name}  ({d.hostLabel}: {r.host})  →  {r.value}
            </p>
          ))}
          {apex ? <p className="text-xs text-muted">{d.apexNote}</p> : null}
          <p className="text-xs text-muted">{d.rmsNote}</p>

          {steps ? (
            <div className="space-y-1 border-t border-warning/30 pt-2">
              <p className="text-xs font-semibold text-foreground">{d.share}</p>
              <div className="flex flex-wrap gap-2">
                <a href={`mailto:?subject=${encodeURIComponent(steps.subject)}&body=${encodeURIComponent(steps.body)}`} className={`${btn} inline-flex items-center gap-1`}>
                  <EnvelopeSimple size={16} /> {d.shareEmail}
                </a>
                <a href={`sms:?&body=${encodeURIComponent(steps.body)}`} className={`${btn} inline-flex items-center gap-1`}>
                  <ChatText size={16} /> {d.shareText}
                </a>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(steps.body)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${btn} inline-flex items-center gap-1`}
                >
                  <WhatsappLogo size={16} /> {d.shareWhatsapp}
                </a>
                <button type="button" onClick={copy} className={`${btn} inline-flex items-center gap-1`}>
                  <Copy size={16} /> {copied ? d.shareCopied : d.shareCopy}
                </button>
              </div>
              <p className="text-xs text-muted">{d.shareHelp}</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {canEdit ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-64 flex-1 space-y-1 text-sm">
            <span className="font-semibold text-foreground">{d.label}</span>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={d.placeholder}
              className="w-full rounded-xl border border-border bg-card px-3 py-2 font-mono text-sm text-foreground focus:border-blue focus:outline-none"
            />
          </label>
          <button type="button" disabled={pending} className={btn} onClick={() => run(() => setCustomDomainAction(input))}>
            {d.set}
          </button>
          {state.domain && !state.verified ? (
            <button type="button" disabled={pending} className={btn} onClick={() => run(verifyCustomDomainAction)}>
              {d.verify}
            </button>
          ) : null}
          {state.domain ? (
            <button type="button" disabled={pending} className={`${btn} hover:border-danger hover:text-danger`} onClick={() => run(removeCustomDomainAction)}>
              {d.remove}
            </button>
          ) : null}
        </div>
      ) : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </section>
  )
}
