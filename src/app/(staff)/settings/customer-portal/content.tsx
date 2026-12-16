'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowSquareOut, Copy } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { PortalSettingsView } from '@/lib/portal/settings-server'
import {
  checkOwnAddressAction,
  removeOwnAddressAction,
  saveOwnAddressAction,
  type OwnAddressActionResult,
} from './actions'

export default function CustomerPortalContent({ view }: { view: PortalSettingsView }) {
  const { t } = useI18n()
  const p = t.portal.settings
  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/settings" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" /> {t.settingsHub.title}
      </Link>
      <div>
        <h1 className="font-display text-2xl font-bold text-navy">{p.title}</h1>
        <p className="mt-1 text-sm text-text-secondary">{p.subtitle}</p>
      </div>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-base font-semibold text-foreground">{p.linkTitle}</h2>
        {!view.access.link ? (
          <p className="text-sm text-muted">{p.linkNotInPlan}</p>
        ) : !view.linkUrl ? (
          <p className="text-sm text-warning">{p.noPublicAddress}</p>
        ) : (
          <>
            <p className="text-sm text-text-secondary">{p.linkHelp}</p>
            <CopyLine value={view.linkUrl} />
          </>
        )}
      </section>

      <OwnAddressSection view={view} />
    </div>
  )
}

/** Phase P2: the portal on the shop's own address (Chain / complimentary). */
function OwnAddressSection({ view }: { view: PortalSettingsView }) {
  const { t } = useI18n()
  const p = t.portal.settings
  const router = useRouter()
  const [pending, start] = useTransition()
  const [host, setHost] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const own = view.own
  const domain = own.domain

  const errorText = (r: OwnAddressActionResult) =>
    r.ok ? null : ((p.errors as Record<string, string>)[r.error] ?? p.errors.failed)

  const run = (fn: () => Promise<OwnAddressActionResult>) =>
    start(async () => {
      setMessage(null)
      const r = await fn()
      setMessage(errorText(r))
      if (r.ok) setHost('')
      router.refresh()
    })

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-base font-semibold text-foreground">{p.ownTitle}</h2>
        {domain ? (
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
              domain.status === 'live' ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning'
            }`}
          >
            {domain.status === 'live' ? p.statusLive : p.statusPending}
          </span>
        ) : null}
      </div>
      <p className="text-sm text-text-secondary">{p.ownHelp}</p>

      {!own.allowed && !domain ? (
        <p className="text-sm text-muted">{p.ownNotInPlan}</p>
      ) : !own.setUp ? (
        <p className="text-sm text-muted">{p.ownNotSetUp}</p>
      ) : !domain ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (host.trim()) run(() => saveOwnAddressAction(host))
          }}
        >
          <label className="block min-w-[16rem] flex-1 space-y-1">
            <span className="text-sm font-semibold text-text-secondary">{p.hostLabel}</span>
            <input
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder={p.hostPlaceholder}
              autoComplete="off"
              spellCheck={false}
              className="block w-full rounded-xl border-2 border-border bg-background px-4 py-2.5 font-mono text-sm text-foreground outline-none focus:border-blue"
            />
          </label>
          <button
            type="submit"
            disabled={pending || !host.trim()}
            className="rounded-xl bg-gold px-4 py-2.5 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
          >
            {p.addAddress}
          </button>
        </form>
      ) : (
        <div className="space-y-3">
          <p className="font-mono text-sm text-foreground">{domain.host}</p>
          <p className="text-sm text-text-secondary">{domain.status === 'live' ? p.liveHelp : p.pendingHelp}</p>
          {domain.status !== 'live' ? (
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">{p.dnsTitle}</h3>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-background text-xs text-muted">
                    <tr>
                      <th className="px-3 py-2">{p.dnsType}</th>
                      <th className="px-3 py-2">{p.dnsName}</th>
                      <th className="px-3 py-2">{p.dnsValue}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border font-mono">
                    {domain.records.map((r) => (
                      <tr key={`${r.type}-${r.name}-${r.value}`}>
                        <td className="px-3 py-2">{r.type}</td>
                        <td className="px-3 py-2 break-all">{r.host}</td>
                        <td className="px-3 py-2 break-all">{r.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {domain.lastError ? (
                <p className="text-xs text-warning">
                  {domain.lastError === 'dns_not_ready' ? p.errors.dns_not_ready : domain.lastError}
                </p>
              ) : null}
            </div>
          ) : null}
          {domain.lastCheckedAt ? (
            <p className="text-xs text-muted">
              {p.lastChecked}: {new Date(domain.lastCheckedAt).toLocaleString()}
            </p>
          ) : null}
          {own.setUp ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => run(checkOwnAddressAction)}
                className="rounded-xl border border-border px-4 py-2 text-sm text-foreground hover:bg-background disabled:opacity-50"
              >
                {p.checkNow}
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (window.confirm(p.removeConfirm)) run(removeOwnAddressAction)
                }}
                className="rounded-xl border border-danger/40 px-4 py-2 text-sm text-danger hover:bg-danger/5 disabled:opacity-50"
              >
                {p.removeAddress}
              </button>
            </div>
          ) : null}
        </div>
      )}
      {message ? <p className="text-sm text-danger">{message}</p> : null}
    </section>
  )
}

/** One address with Copy and Open. */
export function CopyLine({ value }: { value: string }) {
  const { t } = useI18n()
  const p = t.portal.settings
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 break-all rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm text-foreground">
        {value}
      </code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
        }}
        className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-sm text-foreground hover:bg-background"
      >
        <Copy size={14} weight="bold" /> {copied ? p.copied : p.copy}
      </button>
      <a
        href={value}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-sm text-blue hover:bg-background"
      >
        <ArrowSquareOut size={14} weight="bold" /> {p.open}
      </a>
    </div>
  )
}
