'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CheckCircle, Plug, PlugsConnected, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import type { LinkReport } from '@/lib/channels/shopify/connect-server'
import type { ShopifyLocation } from '@/lib/channels/shopify/ops'
import { LinkReportSection, Row } from '@/components/channels/ChannelSettingsParts'
import { ChannelImportSection } from '@/components/channels/ChannelImport'
import {
  completeConnectAction,
  disconnectAction,
  importProductsAction,
  linkBySkuAction,
  loadLocationsAction,
  previewImportAction,
  testConnectionAction,
} from './actions'

export type ShopifyView = {
  /** The shop this page was opened in — the connect must stay on it. */
  tenantId: string
  configured: boolean
  isOwner: boolean
  canLink: boolean
  status: 'connected' | 'error' | 'disconnected'
  shopDomain: string | null
  hasToken: boolean
  locationRef: string | null
  onlineStore: boolean
  connectedAt: string | null
  lastOkAt: string | null
  lastError: string | null
  reconciledAt: string | null
  report: { checked: number; drift: number; queued: number } | null
  scopes: string[]
  prefillShop: string | null
  errorParam: string | null
  connectedParam: 'authorized' | 'reauthorized' | null
}

type Msg = { kind: 'ok' | 'error'; text: string } | null

export default function ShopifySettingsContent({ view }: { view: ShopifyView }) {
  const { t } = useI18n()
  const s = t.salesChannels.shopify
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [msg, setMsg] = useState<Msg>(null)
  const [locations, setLocations] = useState<ShopifyLocation[] | null>(null)
  const [location, setLocation] = useState('')
  const [report, setReport] = useState<LinkReport | null>(null)

  const errText = (code: string) => (s.errors as Record<string, string>)[code] ?? `${s.errors.generic} (${code})`
  const when = (v: string | null) => (v ? shortDateTime(v, timeZone) : '—')

  const needsLocation = view.hasToken && view.status === 'disconnected' && !!view.shopDomain
  const live = view.status !== 'disconnected'
  const reconnect = view.lastError === 'reconnect_needed' || (live && !view.hasToken)

  useEffect(() => {
    if (!needsLocation || !view.isOwner || locations) return
    let cancelled = false
    loadLocationsAction().then((r) => {
      if (cancelled) return
      if (r.ok) {
        setLocations(r.locations)
        if (r.locations.length === 1) setLocation(r.locations[0].id)
      } else setMsg({ kind: 'error', text: errText(r.error) })
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsLocation, view.isOwner])

  function onConnect() {
    if (!location) return
    setMsg(null)
    startTransition(async () => {
      const r = await completeConnectAction(location)
      if (r.ok) {
        setMsg({ kind: r.webhooks === 'ok' ? 'ok' : 'error', text: r.webhooks === 'ok' ? s.connectedToast : s.webhooksFailed })
        router.refresh()
      } else setMsg({ kind: 'error', text: errText(r.error) })
    })
  }

  function onTest() {
    setMsg(null)
    startTransition(async () => {
      const r = await testConnectionAction()
      if (!r.ok) setMsg({ kind: 'error', text: errText(r.error) })
      else
        setMsg({
          kind: r.locationOk && r.failed === 0 ? 'ok' : 'error',
          text: [
            s.testOk.replace('{shop}', r.shopName),
            r.locationOk ? null : s.locationGone,
            r.created > 0 ? s.webhooksRemade.replace('{n}', String(r.created)) : null,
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
      const r = await disconnectAction(reason)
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
      const r = await linkBySkuAction()
      if (r.ok) setReport(r.report)
      else setMsg({ kind: 'error', text: errText(r.error) })
    })
  }

  const connectForm = (label: string) =>
    view.isOwner ? (
      <form action="/api/channels/shopify/start" method="get" className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="store" value={view.tenantId} />
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-semibold text-foreground">{s.domainLabel}</span>
          <input
            name="shop"
            required
            defaultValue={view.prefillShop ?? view.shopDomain ?? ''}
            placeholder="your-store.myshopify.com"
            className="w-72 rounded-xl border border-border bg-card px-3 py-2 font-mono text-sm"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 font-bold text-navy hover:bg-gold-2">
          <Plug size={14} weight="bold" />
          {label}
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
        <h1 className="mt-1 font-display text-2xl font-bold">Shopify</h1>
        <p className="text-sm text-muted">{s.subtitle}</p>
      </div>

      {/* "Now pick the location" only while a location is still to pick: the
          address keeps ?connected= after Finish connecting. */}
      {view.connectedParam && (view.connectedParam === 'reauthorized' || needsLocation) ? (
        <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/5 px-3 py-2 text-sm text-success">
          <CheckCircle size={16} weight="fill" />
          {view.connectedParam === 'authorized' ? s.authorizedToast : s.reauthorizedToast}
        </div>
      ) : null}
      {view.errorParam ? (
        <div className="flex items-center gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          <Warning size={16} weight="fill" />
          {errText(view.errorParam)}
        </div>
      ) : null}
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
        {!view.configured ? (
          <p className="text-sm text-muted">{s.notSetUp}</p>
        ) : needsLocation ? (
          <div className="space-y-3">
            <p className="text-sm">{s.pickLocationHelp.replace('{shop}', view.shopDomain ?? '')}</p>
            {view.isOwner ? (
              <>
                {locations === null ? (
                  <p className="text-sm text-muted">{s.loadingLocations}</p>
                ) : locations.length === 0 ? (
                  <p className="text-sm text-danger">{s.noLocations}</p>
                ) : (
                  <fieldset className="space-y-1">
                    <legend className="text-sm font-semibold">{s.locationLabel}</legend>
                    {locations.map((l) => (
                      <label key={l.id} className="flex items-center gap-2 text-sm">
                        <input type="radio" name="loc" value={l.id} checked={location === l.id} onChange={() => setLocation(l.id)} />
                        {l.name}
                      </label>
                    ))}
                  </fieldset>
                )}
                <p className="text-xs text-muted">{s.billingNote}</p>
                <button
                  type="button"
                  disabled={pending || !location}
                  onClick={onConnect}
                  className="inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
                >
                  <PlugsConnected size={14} weight="bold" />
                  {pending ? s.working : s.finishConnect}
                </button>
              </>
            ) : (
              <p className="text-sm text-muted">{s.ownerOnly}</p>
            )}
          </div>
        ) : live ? (
          <div className="space-y-3 text-sm">
            <div className={`flex items-center gap-2 ${view.status === 'connected' ? 'text-success' : 'text-warning'}`}>
              <PlugsConnected size={16} weight="fill" />
              <span>{view.status === 'connected' ? t.salesChannels.status.connected : t.salesChannels.status.error}</span>
            </div>
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Row k={s.store} v={view.shopDomain ?? '—'} mono />
              <Row k={s.onlineStore} v={view.onlineStore ? s.yes : s.noOnlineStore} />
              <Row k={s.connectedAt} v={when(view.connectedAt)} />
              <Row k={t.salesChannels.lastOk} v={when(view.lastOkAt)} />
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
            {reconnect ? (
              <div className="space-y-2 rounded-xl border border-warning/30 bg-warning/5 p-3">
                <p className="text-sm">{s.reconnectHelp}</p>
                {connectForm(s.connectAgain)}
              </div>
            ) : null}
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
                  onClick={onDisconnect}
                  className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-sm font-medium text-danger hover:bg-danger/10 disabled:opacity-50"
                >
                  {s.disconnect}
                </button>
              ) : null}
            </div>
            <p className="text-xs text-muted">{t.salesChannels.windowWarning}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted">{s.connectHelp}</p>
            {connectForm(s.connect)}
            <p className="text-xs text-muted">{s.scopesNote.replace('{scopes}', view.scopes.join(', '))}</p>
          </div>
        )}
      </section>

      {report ? <LinkReportSection report={report} labels={s} /> : null}

      {/* Under Link by SKU: only once a location is picked (the import reads its counts). */}
      {view.canLink && live && view.hasToken && view.locationRef ? (
        <ChannelImportSection channel="Shopify" preview={previewImportAction} run={importProductsAction} />
      ) : null}
    </div>
  )
}
