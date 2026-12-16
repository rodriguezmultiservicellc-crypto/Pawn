'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Plug, PlugsConnected } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { LinkReportSection, Row, type LinkReportView } from '@/components/channels/ChannelSettingsParts'
import { ChannelImportSection } from '@/components/channels/ChannelImport'
import {
  connectWooAction,
  disconnectWooAction,
  importWooProductsAction,
  linkWooAction,
  previewWooImportAction,
  testWooAction,
} from './actions'

export type WooView = {
  isOwner: boolean
  canLink: boolean
  status: 'connected' | 'error' | 'disconnected'
  siteUrl: string | null
  hasKeys: boolean
  connectedAt: string | null
  lastOkAt: string | null
  lastError: string | null
  ordersPolledAt: string | null
  reconciledAt: string | null
  report: { checked: number; drift: number; queued: number } | null
}

type Msg = { kind: 'ok' | 'error'; text: string } | null

export default function WooSettingsContent({ view }: { view: WooView }) {
  const { t } = useI18n()
  const s = t.salesChannels.woocommerce
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [msg, setMsg] = useState<Msg>(null)
  const [report, setReport] = useState<LinkReportView | null>(null)
  const [site, setSite] = useState(view.siteUrl ?? '')
  const [key, setKey] = useState('')
  const [secret, setSecret] = useState('')
  const [showForm, setShowForm] = useState(false)

  const errText = (code: string) => {
    const errs = s.errors as Record<string, string>
    if (code.startsWith('redirect:')) return s.errors.redirect.replace('{to}', code.slice('redirect:'.length))
    if (code.startsWith('order ')) return s.errors.orderUnreadable.replace('{detail}', code)
    if (code.startsWith('webhooks')) return s.errors.webhooks
    return errs[code] ?? `${s.errors.generic} (${code})`
  }
  const when = (v: string | null) => (v ? shortDateTime(v, timeZone) : '—')
  const live = view.status !== 'disconnected'

  function onConnect(e: React.FormEvent) {
    e.preventDefault()
    setMsg(null)
    startTransition(async () => {
      const r = await connectWooAction({ site, key, secret })
      if (r.ok) {
        setKey('')
        setSecret('')
        setShowForm(false)
        setMsg({ kind: r.webhooks === 'ok' ? 'ok' : 'error', text: r.webhooks === 'ok' ? s.connectedToast : s.webhooksFailed })
        router.refresh()
      } else setMsg({ kind: 'error', text: errText(r.error) })
    })
  }

  function onTest() {
    setMsg(null)
    startTransition(async () => {
      const r = await testWooAction()
      if (!r.ok) setMsg({ kind: 'error', text: errText(r.error) })
      else
        setMsg({
          kind: r.failed === 0 ? 'ok' : 'error',
          text: [
            s.testOk,
            r.created + r.reactivated > 0 ? s.webhooksRemade.replace('{n}', String(r.created + r.reactivated)) : null,
            r.failed > 0 ? s.webhooksFailed : null,
          ]
            .filter(Boolean)
            .join(' '),
        })
      router.refresh()
    })
  }

  function onDisconnect() {
    const reason = prompt(s.disconnectPrompt)
    if (reason === null) return
    if (!confirm(s.disconnectConfirm)) return
    setMsg(null)
    startTransition(async () => {
      const r = await disconnectWooAction(reason)
      if (r.ok) {
        setMsg({ kind: 'ok', text: s.disconnectedToast.replace('{n}', String(r.zeroed)) })
        router.refresh()
      } else setMsg({ kind: 'error', text: errText(r.error) })
    })
  }

  function onLink() {
    setMsg(null)
    setReport(null)
    startTransition(async () => {
      const r = await linkWooAction()
      if (r.ok) setReport(r.report)
      else setMsg({ kind: 'error', text: errText(r.error) })
    })
  }

  const input = 'w-full rounded-xl border border-border bg-card px-3 py-2 font-mono text-sm'
  const connectForm = view.isOwner ? (
    <form onSubmit={onConnect} className="space-y-3">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-text-secondary">
        <li>{s.step1}</li>
        <li>{s.step2}</li>
        <li>{s.step3}</li>
      </ol>
      <label className="block space-y-1 text-sm">
        <span className="font-semibold text-foreground">{s.siteLabel}</span>
        <input
          value={site}
          onChange={(e) => setSite(e.target.value)}
          required
          placeholder="https://yourstore.com"
          className={input}
          autoComplete="off"
          spellCheck={false}
          inputMode="url"
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-semibold text-foreground">{s.keyLabel}</span>
        <input value={key} onChange={(e) => setKey(e.target.value)} required placeholder="ck_…" className={input} autoComplete="off" spellCheck={false} />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-semibold text-foreground">{s.secretLabel}</span>
        <input
          type="password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          required
          placeholder="cs_…"
          className={input}
          autoComplete="new-password"
          spellCheck={false}
        />
      </label>
      <p className="text-xs text-muted">{s.keysKept}</p>
      {!live ? <p className="text-xs text-muted">{s.billingNote}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
      >
        <Plug size={14} weight="bold" />
        {pending ? s.working : live ? s.saveKeys : s.connect}
      </button>
    </form>
  ) : (
    <p className="text-sm text-muted">{s.ownerOnly}</p>
  )

  return (
    <div className="space-y-6">
      <div>
        <Link href="/settings/integrations" className="text-sm text-blue hover:underline">
          ← {s.back}
        </Link>
        <h1 className="mt-1 font-display text-2xl font-bold">WooCommerce</h1>
        <p className="text-sm text-muted">{s.subtitle}</p>
      </div>

      {msg ? (
        <div
          className={`rounded-xl border px-3 py-2 text-sm ${
            msg.kind === 'ok' ? 'border-success/30 bg-success/5 text-success' : 'border-danger/30 bg-danger/5 text-danger'
          }`}
        >
          {msg.text}
        </div>
      ) : null}

      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold text-foreground">{s.connectionTitle}</h2>
        {live ? (
          <div className="space-y-3 text-sm">
            <div className={`flex items-center gap-2 ${view.status === 'connected' ? 'text-success' : 'text-warning'}`}>
              <PlugsConnected size={16} weight="fill" />
              <span>{view.status === 'connected' ? t.salesChannels.status.connected : t.salesChannels.status.error}</span>
            </div>
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Row k={s.site} v={view.siteUrl ?? '—'} mono />
              <Row k={s.connectedAt} v={when(view.connectedAt)} />
              <Row k={t.salesChannels.lastOk} v={when(view.lastOkAt)} />
              <Row k={s.ordersChecked} v={when(view.ordersPolledAt)} />
              {view.lastError ? <Row k={t.salesChannels.lastError} v={errText(view.lastError)} /> : null}
              <Row
                k={s.nightlyCheck}
                v={
                  view.report && view.reconciledAt
                    ? s.nightlyReport
                        .replace('{when}', when(view.reconciledAt))
                        .replace('{checked}', String(view.report.checked))
                        .replace('{drift}', String(view.report.drift))
                        .replace('{queued}', String(view.report.queued))
                    : s.nightlyNotYet
                }
              />
            </dl>
            {!view.hasKeys ? <p className="text-sm text-warning">{s.keysMissing}</p> : null}
            <div className="flex flex-wrap gap-2 pt-1">
              {view.isOwner ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={onTest}
                  className="rounded-xl border border-border bg-card px-3 py-2 text-sm hover:bg-background disabled:opacity-50"
                >
                  {s.test}
                </button>
              ) : null}
              {view.canLink ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={onLink}
                  className="rounded-xl border border-border bg-card px-3 py-2 text-sm hover:bg-background disabled:opacity-50"
                >
                  {s.linkBySku}
                </button>
              ) : null}
              {view.isOwner ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setShowForm((v) => !v)}
                  className="rounded-xl border border-border bg-card px-3 py-2 text-sm hover:bg-background disabled:opacity-50"
                >
                  {s.newKeys}
                </button>
              ) : null}
              {view.isOwner ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={onDisconnect}
                  className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm font-medium text-danger hover:bg-danger/10 disabled:opacity-50"
                >
                  {s.disconnect}
                </button>
              ) : null}
            </div>
            {showForm || !view.hasKeys ? <div className="rounded-xl border border-border p-3">{connectForm}</div> : null}
            <p className="text-xs text-muted">{s.pollNote}</p>
            <p className="text-xs text-muted">{t.salesChannels.windowWarning}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted">{s.connectHelp}</p>
            {connectForm}
          </div>
        )}
      </section>

      {report ? <LinkReportSection report={report} labels={s} /> : null}

      {view.canLink && live && view.hasKeys ? (
        <ChannelImportSection channel="WooCommerce" preview={previewWooImportAction} run={importWooProductsAction} />
      ) : null}
    </div>
  )
}
