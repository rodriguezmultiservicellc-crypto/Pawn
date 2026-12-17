'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { EnvelopeSimple, QrCode } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDate } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import type { BuyerAnswers } from '@/lib/ffl/buyer-checkin'
import type { CustomerCheckin } from '@/lib/ffl/buyer-checkin-server'
import { closeBuyerCheckinAction, createBuyerCheckinAction } from '@/app/(staff)/ffl/buyer-checkin-actions'

const BTN = 'inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50'
const GOLD = 'inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50'

/**
 * Firearm buyer check-in on the customer's page (patches/0298): make the link
 * (email it, or show its QR code at the counter), see what the buyer entered,
 * and clear it when done. NOT a Form 4473 — the card says so.
 */
export function BuyerCheckinCard({ customerId, checkin }: { customerId: string; checkin: CustomerCheckin | null }) {
  const { t } = useI18n()
  const b = t.buyerCheckin
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [link, setLink] = useState<{ url: string; qrSvg: string; emailed: keyof typeof b.emailed } | null>(null)
  const [copied, setCopied] = useState(false)

  const make = (sendEmail: boolean) => {
    setError(null)
    setCopied(false)
    start(async () => {
      const r = await createBuyerCheckinAction(customerId, sendEmail)
      if (!r.ok) {
        setError(b.errors[r.error])
        return
      }
      setLink({ url: r.url, qrSvg: r.qrSvg, emailed: r.emailed })
      router.refresh()
    })
  }
  const close = (as: 'closed' | 'cancelled') => {
    if (!checkin || !window.confirm(as === 'closed' ? b.doneConfirm : b.cancelConfirm)) return
    setError(null)
    start(async () => {
      const r = await closeBuyerCheckinAction(checkin.id, customerId, as)
      if (!r.ok) setError(b.errors.failed)
      setLink(null)
      router.refresh()
    })
  }

  const open = checkin && (checkin.state === 'waiting' || checkin.state === 'submitted')
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4" aria-labelledby="buyer-checkin-h">
      <h2 id="buyer-checkin-h" className="text-sm font-semibold text-foreground">{b.title}</h2>
      <p className="text-xs text-muted">{b.help}</p>

      {checkin ? (
        <p className="text-sm text-foreground">
          <span className={`font-semibold ${checkin.state === 'submitted' ? 'text-success' : ''}`}>{b.states[checkin.state]}</span>
          <span className="text-muted">
            {' · '}
            {b.sentOn.replace('{date}', shortDate(checkin.createdAt, timeZone))}
            {checkin.emailedTo ? ` · ${b.emailedTo.replace('{email}', checkin.emailedTo)}` : ''}
            {checkin.state === 'waiting' ? ` · ${b.expires.replace('{date}', shortDate(checkin.expiresAt, timeZone))}` : ''}
          </span>
        </p>
      ) : null}

      {checkin?.answers ? <Answers a={checkin.answers} /> : null}

      {link ? (
        <div className="rounded-xl border border-border bg-background p-3">
          {link.emailed !== 'not_asked' ? (
            <p className={`mb-2 text-sm font-semibold ${link.emailed === 'sent' ? 'text-success' : 'text-danger'}`}>{b.emailed[link.emailed]}</p>
          ) : null}
          <p className="text-sm text-foreground">{b.linkTitle}</p>
          <div className="mt-2 flex flex-wrap items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- an SVG made on the server for this link */}
            <img src={`data:image/svg+xml;utf8,${encodeURIComponent(link.qrSvg)}`} alt="" className="h-40 w-40 rounded-lg bg-white p-1" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="break-all font-mono text-xs text-foreground">{link.url}</p>
              <button
                type="button"
                className={BTN}
                onClick={() => {
                  void navigator.clipboard.writeText(link.url).then(() => setCopied(true))
                }}
              >
                {copied ? b.copied : b.copy}
              </button>
              <p className="text-xs text-muted">{b.linkOnce}</p>
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={open ? BTN : GOLD} disabled={pending} onClick={() => make(true)}>
          <EnvelopeSimple size={16} weight="bold" /> {pending ? b.working : open ? `${b.again}: ${b.send}` : b.send}
        </button>
        <button type="button" className={BTN} disabled={pending} onClick={() => make(false)}>
          <QrCode size={16} weight="bold" /> {open ? `${b.again}: ${b.show}` : b.show}
        </button>
        {checkin?.state === 'submitted' ? (
          <button type="button" className={GOLD} disabled={pending} onClick={() => close('closed')}>
            {b.done}
          </button>
        ) : null}
        {checkin?.state === 'waiting' ? (
          <button type="button" className={`${BTN} text-danger`} disabled={pending} onClick={() => close('cancelled')}>
            {b.cancel}
          </button>
        ) : null}
      </div>
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
    </section>
  )
}

function Answers({ a }: { a: BuyerAnswers }) {
  const { t } = useI18n()
  const b = t.buyerCheckin
  const p = b.page
  const rows: Array<[string, string]> = [
    [b.fields.name, [a.last_name, [a.first_name, a.middle_name].filter(Boolean).join(' ')].join(', ')],
    [b.fields.address, `${a.street}, ${a.city}, ${a.state} ${a.zip}`],
    [b.fields.county, a.county],
    [b.fields.in_city_limits, p.cityLimits[a.in_city_limits]],
    [b.fields.birth_place, a.birth_country || `${a.birth_city}, ${a.birth_state}`],
    [b.fields.birth_date, a.birth_date],
    [b.fields.height, `${a.height_ft} ${p.feet} ${a.height_in} ${p.inches}`],
    [b.fields.weight, String(a.weight_lbs)],
    [b.fields.sex, p.sexes[a.sex]],
    [b.fields.ethnicity, p.ethnicities[a.ethnicity]],
    [b.fields.races, a.races.map((r) => p.raceNames[r]).join(', ')],
    [b.fields.citizenship, a.citizenship === 'usa' ? p.citizenUs : a.citizenship],
  ]
  return (
    <div className="rounded-xl border border-border bg-background p-3">
      <p className="text-sm font-semibold text-foreground">{b.answersTitle}</p>
      <p className="mb-2 text-xs text-muted">{b.answersNote}</p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-2">
            <dt className="shrink-0 text-muted">{k}:</dt>
            <dd className="font-semibold text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
