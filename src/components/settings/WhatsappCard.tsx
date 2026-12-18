'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { WhatsappLogo } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatCents } from '@/lib/saas/types'
import { WhatsappBusinessProfile } from './WhatsappBusinessProfile'
import {
  disconnectWhatsappAction,
  refreshWhatsappAction,
  setWhatsappFirstAction,
  startWhatsappAction,
  type WhatsappActionResult,
} from '@/app/(staff)/settings/communications/whatsapp-actions'

export type WhatsappView = {
  /** Sol can reach Kapso (KAPSO_API_KEY set). */
  available: boolean
  readFailed: boolean
  status: 'pending' | 'connected' | 'disconnected' | null
  number: string | null
  verifiedName: string | null
  whatsappFirst: boolean
  lastError: string | null
  templates: Array<{ name: string; statuses: Record<'en' | 'es', string> }>
  /** Just back from Kapso's setup link. */
  returned: 'connected' | 'failed' | null
  reason: string | null
}

export type TwoWayBilling = { twoWayCents: number | null; comp: boolean }

/** What two-way texting costs this store (shared by the Text inbox switch and this card). */
export function TwoWayPriceNote({ billing }: { billing: TwoWayBilling }) {
  const { t } = useI18n()
  if (billing.comp) return <p className="mt-2 text-sm text-muted">{t.whatsapp.priceComp}</p>
  if (billing.twoWayCents === null) return null
  return <p className="mt-2 text-sm text-muted">{t.whatsapp.price.replace('{price}', formatCents(billing.twoWayCents))}</p>
}

/**
 * Settings → Communications → WhatsApp (rule 80, patches/0302). The owner
 * connects the store's OWN WhatsApp number through Kapso's setup link
 * (Facebook login); Meta bills the store for its WhatsApp messages, Sol bills
 * the two-way texting add-on. The messages the store starts are templates
 * Meta approves — their status per language is listed here.
 */
export function WhatsappCard({
  view,
  isOwner,
  billing,
  twoWayOn,
}: {
  view: WhatsappView
  isOwner: boolean
  billing: TwoWayBilling
  /** The Text inbox is on (the add-on is already billed). */
  twoWayOn: boolean
}) {
  const { t, lang } = useI18n()
  const w = t.whatsapp
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const connected = view.status === 'connected'

  const run = (fn: () => Promise<WhatsappActionResult>, after?: (r: WhatsappActionResult) => void) => {
    setError(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) {
        setError(w.errors[r.error])
        return
      }
      if (after) after(r)
      else router.refresh()
    })
  }

  const returnedText =
    view.returned === 'connected'
      ? w.returnedConnected
      : view.returned === 'failed'
        ? (w.returnedFailed as Record<string, string>)[view.reason ?? ''] ?? w.returnedFailed.failed
        : null

  return (
    <section id="whatsapp" className="rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <WhatsappLogo size={20} className="text-foreground" />
        <h2 className="text-base font-semibold text-foreground">{w.title}</h2>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${connected ? 'bg-success/10 text-success' : 'bg-background text-muted'}`}
        >
          {connected ? w.connected : view.status === 'pending' ? w.pending : w.notConnected}
        </span>
      </div>
      <p className="mt-2 text-sm text-muted">{w.help}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
        <li>{w.point1}</li>
        <li>{w.point2}</li>
        <li>{w.point3}</li>
      </ul>
      <TwoWayPriceNote billing={billing} />
      {!connected && twoWayOn && !billing.comp && billing.twoWayCents !== null ? (
        <p className="mt-1 text-sm text-muted">{w.alreadyBilled}</p>
      ) : null}

      {returnedText ? (
        <p
          role="status"
          className={`mt-3 rounded-xl border p-3 text-sm ${view.returned === 'connected' ? 'border-success/30 bg-success/5 text-foreground' : 'border-danger/30 bg-danger/5 text-danger'}`}
        >
          {returnedText}
        </p>
      ) : null}

      {view.readFailed ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {w.readFailed}
        </p>
      ) : !view.available ? (
        <p className="mt-3 text-sm text-muted">{w.notAvailable}</p>
      ) : connected ? (
        <div className="mt-4 space-y-4">
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted">{w.number}</dt>
              <dd className="font-mono text-foreground">{view.number ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-muted">{w.name}</dt>
              <dd className="text-foreground">{view.verifiedName ?? '—'}</dd>
            </div>
          </dl>

          <label className="flex items-start gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              className="mt-1"
              checked={view.whatsappFirst}
              disabled={!isOwner || pending}
              onChange={(e) => run(() => setWhatsappFirstAction(e.target.checked))}
            />
            <span>
              <span className="font-semibold">{w.first}</span>
              <span className="block text-muted">{w.firstHelp}</span>
            </span>
          </label>

          {isOwner ? <WhatsappBusinessProfile /> : null}

          <div>
            <h3 className="text-sm font-semibold text-foreground">{w.templatesTitle}</h3>
            <p className="text-xs text-muted">{w.templatesHelp}</p>
            <table className="mt-2 w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
                  <th className="py-1 pr-2">{w.message}</th>
                  <th className="py-1 pr-2">EN</th>
                  <th className="py-1">ES</th>
                </tr>
              </thead>
              <tbody>
                {view.templates.map((tpl) => (
                  <tr key={tpl.name} className="border-b border-border last:border-0">
                    <td className="py-1.5 pr-2 text-foreground">{(w.templateNames as Record<string, string>)[tpl.name] ?? tpl.name}</td>
                    <td className="py-1.5 pr-2">
                      <TemplateStatus status={tpl.statuses.en} />
                    </td>
                    <td className="py-1.5">
                      <TemplateStatus status={tpl.statuses.es} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {view.lastError ? <p className="mt-2 text-xs text-danger">{w.lastError}</p> : null}
          </div>

          {isOwner ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => run(refreshWhatsappAction)}
                className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50"
              >
                {pending ? w.working : w.refresh}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(w.disconnectConfirm)) run(disconnectWhatsappAction)
                }}
                className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-danger hover:bg-background disabled:opacity-50"
              >
                {w.disconnect}
              </button>
              <Link href="/messages" className="self-center text-sm font-semibold text-blue hover:underline">
                {w.openInbox}
              </Link>
            </div>
          ) : null}
        </div>
      ) : isOwner ? (
        <div className="mt-4">
          <p className="mb-2 text-sm text-muted">{w.connectHelp}</p>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              run(
                () => startWhatsappAction(lang),
                (r) => {
                  if (r.ok && r.url) window.location.href = r.url
                },
              )
            }
            className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
          >
            {pending ? w.working : view.status === 'pending' ? w.connectAgain : w.connect}
          </button>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">{w.ownerOnly}</p>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </section>
  )
}

function TemplateStatus({ status }: { status: string }) {
  const { t } = useI18n()
  const s = t.whatsapp.statuses as Record<string, string>
  const tone =
    status === 'APPROVED'
      ? 'text-success'
      : status === 'REJECTED' || status === 'ERROR' || status === 'PAUSED' || status === 'DISABLED'
        ? 'text-danger'
        : 'text-warning'
  return <span className={`text-xs font-semibold ${tone}`}>{s[status] ?? s.PENDING}</span>
}
