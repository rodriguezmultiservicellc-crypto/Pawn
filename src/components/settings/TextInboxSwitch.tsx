'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChatsCircle } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { setTextInboxAction } from '@/app/(staff)/settings/communications/text-inbox-actions'
import { TwoWayPriceNote, type TwoWayBilling } from './WhatsappCard'

/**
 * Settings → Communications → Two-way texting (patches/0296). The owner turns
 * it on: Sol points the store's Twilio number at the store's own inbox. When
 * the number's incoming texts already go to another program, the owner is
 * told where and must confirm before Sol takes them.
 */
export function TextInboxSwitch({ enabled, isOwner, billing }: { enabled: boolean; isOwner: boolean; billing: TwoWayBilling }) {
  const { t } = useI18n()
  const s = t.textInbox.setup
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [replaces, setReplaces] = useState<string | null>(null)

  const run = (on: boolean, confirmReplace: boolean) => {
    setError(null)
    start(async () => {
      const r = await setTextInboxAction(on, confirmReplace)
      if (r.ok) {
        setReplaces(null)
        router.refresh()
        return
      }
      if (r.error === 'replaces') {
        setReplaces(r.host)
        return
      }
      setError(s.errors[r.error])
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <ChatsCircle size={20} className="text-foreground" />
        <h2 className="text-base font-semibold text-foreground">{s.title}</h2>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${enabled ? 'bg-success/10 text-success' : 'bg-background text-muted'}`}>
          {enabled ? s.on : s.off}
        </span>
      </div>
      <p className="mt-2 text-sm text-muted">{s.help}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
        <li>{s.point1}</li>
        <li>{s.point2}</li>
        <li>{s.point3}</li>
      </ul>
      <TwoWayPriceNote billing={billing} />

      {replaces ? (
        <div className="mt-3 space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-foreground">
          <p className="font-semibold">{s.replacesTitle.replace('{host}', replaces)}</p>
          <p>{s.replacesBody}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => run(true, true)} className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50">
              {pending ? s.working : s.replacesConfirm}
            </button>
            <button type="button" disabled={pending} onClick={() => setReplaces(null)} className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold">
              {s.cancel}
            </button>
          </div>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {isOwner ? (
          enabled ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (window.confirm(s.turnOffConfirm)) run(false, false)
              }}
              className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50"
            >
              {pending ? s.working : s.turnOff}
            </button>
          ) : !replaces ? (
            <button type="button" disabled={pending} onClick={() => run(true, false)} className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50">
              {pending ? s.working : s.turnOn}
            </button>
          ) : null
        ) : (
          <p className="text-sm text-muted">{s.ownerOnly}</p>
        )}
        {enabled ? (
          <Link href="/messages" className="text-sm font-semibold text-blue hover:underline">
            {s.openInbox}
          </Link>
        ) : null}
      </div>
      {error ? <p role="alert" className="mt-2 text-sm text-danger">{error}</p> : null}
    </section>
  )
}
