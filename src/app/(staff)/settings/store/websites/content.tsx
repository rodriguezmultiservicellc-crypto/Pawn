'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Bell, Check, Copy, Globe, Key, Plus, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { absoluteTimestamp } from '@/lib/format/datetime'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import type { SettingsSite } from '@/lib/storefront/sites-server'
import type { SiteForm } from '@/lib/storefront/sites'
import {
  createTokenAction,
  deleteSiteAction,
  newWebhookSecretAction,
  removeWebhookAction,
  revokeTokenAction,
  saveSiteAction,
  saveWebhookAction,
  testWebhookAction,
  type WebsiteError,
} from './actions'

const inputCls =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'
const goldBtn =
  'inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50'
const plainBtn =
  'inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-background disabled:opacity-50'

const EMPTY: SiteForm = { name: '', hosts: '', orderPageTemplate: '', productPageTemplate: '' }

/**
 * Settings → Online store → Websites. No <form> anywhere on this page: every
 * button calls its action directly (rule 44 — never a form inside a form).
 */
export default function WebsitesContent({
  sites,
  solCustomDomain,
  apiBase,
  tokensPerSite,
}: {
  sites: SettingsSite[]
  /** tenants.custom_domain, normalized — warned about when a site uses it. */
  solCustomDomain: string | null
  apiBase: string
  tokensPerSite: number
}) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const [adding, setAdding] = useState(false)

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <Link href="/settings/store" className="inline-flex items-center gap-1 text-sm text-blue hover:text-blue-2">
          <ArrowLeft size={14} /> {t.storeSettings.title}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{w.title}</h1>
        <p className="mt-1 text-sm text-muted">{w.subtitle}</p>
        <p className="mt-2 text-xs text-muted">
          {w.apiBase}: <code className="font-mono text-foreground">{apiBase}</code>
        </p>
      </div>

      {sites.length === 0 && !adding ? <p className="text-sm text-muted">{w.none}</p> : null}

      {sites.map((s) => (
        <SiteCard key={s.id} site={s} solCustomDomain={solCustomDomain} tokensPerSite={tokensPerSite} />
      ))}

      {adding ? (
        <SiteEditor initial={EMPTY} siteId={null} onDone={() => setAdding(false)} />
      ) : (
        <button type="button" className={goldBtn} onClick={() => setAdding(true)}>
          <Plus size={16} /> {w.add}
        </button>
      )}
    </div>
  )
}

function useErrorText() {
  const { t } = useI18n()
  return (e: WebsiteError) => t.storeSettings.websites.errors[e]
}

function SiteEditor({ initial, siteId, onDone }: { initial: SiteForm; siteId: string | null; onDone: () => void }) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const errorText = useErrorText()
  const router = useRouter()
  const [v, setV] = useState(initial)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = (k: keyof SiteForm, val: string) => setV((p) => ({ ...p, [k]: val }))

  const save = () => {
    setErr(null)
    start(async () => {
      const r = await saveSiteAction(v, siteId)
      if (!r.ok) {
        setErr(errorText(r.error))
        return
      }
      router.refresh()
      onDone()
    })
  }

  const field = (k: keyof SiteForm, label: string, help?: string, area = false) => (
    <label className="block space-y-1 text-sm">
      <span className="font-semibold text-foreground">{label}</span>
      {area ? (
        <textarea rows={2} value={v[k]} onChange={(e) => set(k, e.target.value)} className={`${inputCls} font-mono`} />
      ) : (
        <input
          type="text"
          value={v[k]}
          onChange={(e) => set(k, e.target.value)}
          className={`${inputCls} ${k === 'name' ? '' : 'font-mono'}`}
        />
      )}
      {help ? <span className="block text-xs text-muted">{help}</span> : null}
    </label>
  )

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      {field('name', w.name)}
      {field('hosts', w.hosts, w.hostsHelp, true)}
      {field('orderPageTemplate', w.orderTemplate, w.orderTemplateHelp)}
      {field('productPageTemplate', w.productTemplate, w.productTemplateHelp)}
      {err ? <p className="text-sm text-danger">{err}</p> : null}
      <div className="flex items-center gap-2">
        <button type="button" className={goldBtn} disabled={pending} onClick={save}>
          {pending ? w.saving : w.save}
        </button>
        <button type="button" className={plainBtn} disabled={pending} onClick={onDone}>
          {w.cancel}
        </button>
      </div>
    </section>
  )
}

function SiteCard({
  site,
  solCustomDomain,
  tokensPerSite,
}: {
  site: SettingsSite
  solCustomDomain: string | null
  tokensPerSite: number
}) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const errorText = useErrorText()
  const router = useRouter()
  const tz = useShopTimeZone()
  const [editing, setEditing] = useState(false)
  // The new token lives only in this component's memory: shown once, never stored.
  const [shown, setShown] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const when = (iso: string) => absoluteTimestamp(iso, tz)

  if (editing) {
    return (
      <SiteEditor
        siteId={site.id}
        initial={{
          name: site.name,
          hosts: site.hosts.join('\n'),
          orderPageTemplate: site.orderPageTemplate,
          productPageTemplate: site.productPageTemplate ?? '',
        }}
        onDone={() => setEditing(false)}
      />
    )
  }

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: WebsiteError }>) => {
    setErr(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) {
        setErr(errorText(r.error))
        return
      }
      router.refresh()
    })
  }

  const makeToken = () => {
    setErr(null)
    setCopied(false)
    start(async () => {
      const r = await createTokenAction(site.id)
      if (!r.ok) {
        setErr(errorText(r.error))
        return
      }
      setShown(r.token)
      router.refresh()
    })
  }

  const copy = async () => {
    if (!shown) return
    try {
      await navigator.clipboard.writeText(shown)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard blocked: the token is selectable text */
    }
  }

  const live = site.tokens.filter((k) => !k.revokedAt)
  const clash = solCustomDomain && site.hosts.includes(solCustomDomain) ? solCustomDomain : null

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Globe size={18} /> {site.name}
          </h2>
          <p className="mt-1 font-mono text-xs text-muted">{site.hosts.join(' · ')}</p>
          <p className="mt-1 truncate font-mono text-xs text-muted">{site.orderPageTemplate}</p>
          {site.productPageTemplate ? (
            <p className="truncate font-mono text-xs text-muted">{site.productPageTemplate}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" className={plainBtn} disabled={pending} onClick={() => setEditing(true)}>
            {w.edit}
          </button>
          <button
            type="button"
            className={`${plainBtn} text-danger`}
            disabled={pending}
            onClick={() => {
              if (window.confirm(w.deleteConfirm.replace('{name}', site.name))) run(() => deleteSiteAction(site.id))
            }}
          >
            {w.delete}
          </button>
        </div>
      </div>

      {clash ? (
        <p className="flex items-start gap-2 text-xs text-warning">
          <Warning size={16} className="mt-0.5 shrink-0" />
          {w.customDomainWarning.replace('{domain}', clash)}
        </p>
      ) : null}

      <div className="space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Key size={16} /> {w.tokens}
        </h3>
        <p className="text-xs text-muted">{w.tokensHelp}</p>

        {shown ? (
          <div className="space-y-2 rounded-xl border border-warning p-3">
            <p className="text-xs font-semibold text-warning">{w.tokenOnce}</p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">
                {shown}
              </code>
              <button type="button" className={plainBtn} onClick={copy}>
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? w.copied : w.copy}
              </button>
            </div>
            <button type="button" className={plainBtn} onClick={() => setShown(null)}>
              {w.done}
            </button>
          </div>
        ) : null}

        <ul className="divide-y divide-border text-xs">
          {site.tokens.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-3 py-2">
              <span className="font-mono text-foreground">{w.tokenEnds.replace('{hint}', k.hint)}</span>
              <span className="flex-1 text-muted">
                {w.created.replace('{date}', when(k.createdAt))} ·{' '}
                {k.revokedAt
                  ? w.revokedOn.replace('{date}', when(k.revokedAt))
                  : k.lastUsedAt
                    ? w.lastUsed.replace('{date}', when(k.lastUsedAt))
                    : w.neverUsed}
              </span>
              {!k.revokedAt ? (
                <button
                  type="button"
                  className={`${plainBtn} text-danger`}
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm(w.revokeConfirm.replace('{hint}', k.hint))) run(() => revokeTokenAction(k.id))
                  }}
                >
                  {w.revoke}
                </button>
              ) : null}
            </li>
          ))}
        </ul>

        {live.length < tokensPerSite ? (
          <button type="button" className={plainBtn} disabled={pending} onClick={makeToken}>
            <Key size={14} /> {w.makeToken}
          </button>
        ) : null}
        {err ? <p className="text-sm text-danger">{err}</p> : null}
      </div>

      <WebhookSection site={site} />
    </section>
  )
}

/**
 * Where Sol sends its pings (patches/0254). The signing secret lives only in
 * this component's memory: shown once, never stored in the page.
 */
function WebhookSection({ site }: { site: SettingsSite }) {
  const { t } = useI18n()
  const w = t.storeSettings.websites
  const h = w.webhook
  const errorText = useErrorText()
  const router = useRouter()
  const tz = useShopTimeZone()
  const [url, setUrl] = useState(site.webhookUrl ?? '')
  const [secret, setSecret] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const act = (fn: () => Promise<void>) => {
    setErr(null)
    setNote(null)
    start(fn)
  }

  const copy = async () => {
    if (!secret) return
    try {
      await navigator.clipboard.writeText(secret)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard blocked: the secret is selectable text */
    }
  }

  return (
    <div className="space-y-2 border-t border-border pt-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Bell size={16} /> {h.title}
      </h3>
      <p className="text-xs text-muted">{h.help}</p>
      <label className="block space-y-1 text-sm">
        <span className="font-semibold text-foreground">{h.url}</span>
        <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} className={`${inputCls} font-mono`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={plainBtn}
          disabled={pending}
          onClick={() =>
            act(async () => {
              const r = await saveWebhookAction(site.id, url)
              if (!r.ok) return setErr(errorText(r.error))
              if (r.secret) {
                setCopied(false)
                setSecret(r.secret)
              }
              router.refresh()
            })
          }
        >
          {h.save}
        </button>
        {site.webhookUrl ? (
          <>
            <button
              type="button"
              className={plainBtn}
              disabled={pending}
              onClick={() =>
                act(async () => {
                  const r = await testWebhookAction(site.id)
                  if (!r.ok) return setErr(errorText(r.error))
                  setNote(
                    r.refused
                      ? h.testAddressRefused
                      : r.status == null
                        ? h.testNoAnswer
                        : h.testAnswered.replace('{status}', String(r.status)),
                  )
                })
              }
            >
              {h.test}
            </button>
            <button
              type="button"
              className={plainBtn}
              disabled={pending}
              onClick={() => {
                if (!window.confirm(h.newSecretConfirm)) return
                act(async () => {
                  const r = await newWebhookSecretAction(site.id)
                  if (!r.ok) return setErr(errorText(r.error))
                  setCopied(false)
                  setSecret(r.secret)
                  router.refresh()
                })
              }}
            >
              {h.newSecret}
            </button>
            <button
              type="button"
              className={`${plainBtn} text-danger`}
              disabled={pending}
              onClick={() => {
                if (!window.confirm(h.removeConfirm)) return
                act(async () => {
                  const r = await removeWebhookAction(site.id)
                  if (!r.ok) return setErr(errorText(r.error))
                  setUrl('')
                  setSecret(null)
                  router.refresh()
                })
              }}
            >
              {h.remove}
            </button>
          </>
        ) : null}
      </div>
      {secret ? (
        <div className="space-y-2 rounded-xl border border-warning p-3">
          <p className="text-xs font-semibold text-warning">{h.secretOnce}</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-xl border border-border bg-background px-3 py-2 font-mono text-xs text-foreground">
              {secret}
            </code>
            <button type="button" className={plainBtn} onClick={copy}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? w.copied : w.copy}
            </button>
          </div>
          <button type="button" className={plainBtn} onClick={() => setSecret(null)}>
            {w.done}
          </button>
        </div>
      ) : null}
      {site.lastDeliveredAt ? (
        <p className="text-xs text-muted">{h.lastDelivered.replace('{date}', absoluteTimestamp(site.lastDeliveredAt, tz))}</p>
      ) : null}
      {site.failed24h > 0 ? (
        <p className="text-xs text-warning">{h.failed.replace('{count}', String(site.failed24h))}</p>
      ) : null}
      {note ? <p className="text-xs text-muted">{note}</p> : null}
      {err ? <p className="text-sm text-danger">{err}</p> : null}
    </div>
  )
}
