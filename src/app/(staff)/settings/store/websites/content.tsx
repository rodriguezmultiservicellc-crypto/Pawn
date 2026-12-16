'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowSquareOut, Bell, Check, Copy, Globe, Key, PaintBrush, Plus, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { absoluteTimestamp } from '@/lib/format/datetime'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import type { SettingsSite } from '@/lib/storefront/sites-server'
import type { SiteForm } from '@/lib/storefront/sites'
import {
  colorsOf,
  DEFAULT_SITE_STYLE,
  SITE_STYLES,
  STYLES_DEMO_URL,
  type SiteStyle,
  type SiteStyleKey,
} from '@/lib/storefront/styles'
import {
  createTokenAction,
  deleteSiteAction,
  newWebhookSecretAction,
  removeWebhookAction,
  revokeTokenAction,
  saveSiteAction,
  saveSiteStyleAction,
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
  // Chosen here only when ADDING; a saved website changes its style on its card.
  const [style, setStyle] = useState<SiteStyle>(DEFAULT_SITE_STYLE)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const set = (k: keyof SiteForm, val: string) => setV((p) => ({ ...p, [k]: val }))

  const save = () => {
    setErr(null)
    start(async () => {
      const r = await saveSiteAction(v, siteId, siteId ? null : style)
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
      {siteId === null ? (
        <div className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <PaintBrush size={16} /> {w.style.title}
          </h3>
          <StyleHelp />
          <StylePicker value={style} current={null} onChange={setStyle} disabled={pending} />
        </div>
      ) : null}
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

      <StyleSection site={site} />

      <WebhookSection site={site} />
    </section>
  )
}

/** The help line and the link to the live demos of every style. */
function StyleHelp() {
  const { t } = useI18n()
  const st = t.storeSettings.websites.style
  return (
    <p className="text-xs text-muted">
      {st.help}{' '}
      <a
        href={STYLES_DEMO_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-semibold text-blue hover:text-blue-2"
      >
        {st.seeStyles} <ArrowSquareOut size={12} />
      </a>
    </p>
  )
}

/**
 * The three styles as cards (name + one line), then the chosen style's colors
 * as two-color swatches. `current` = what the website has now (marked).
 * Buttons only — no <form> (rule 44).
 */
function StylePicker({
  value,
  current,
  onChange,
  disabled,
}: {
  value: SiteStyle
  current: SiteStyle | null
  onChange: (v: SiteStyle) => void
  disabled: boolean
}) {
  const { t } = useI18n()
  const st = t.storeSettings.websites.style
  const pickStyle = (key: SiteStyleKey) => {
    if (key === value.style) return
    const color = current && current.style === key ? current.color : colorsOf(key)[0].key
    onChange({ style: key, color } as SiteStyle)
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={st.styleLabel}>
        {SITE_STYLES.map((s) => {
          const on = s.key === value.style
          return (
            <button
              key={s.key}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              onClick={() => pickStyle(s.key)}
              className={`flex flex-col rounded-xl border p-3 text-left transition-all hover:-translate-y-1 hover:shadow-lg disabled:opacity-50 ${
                on ? 'border-blue ring-2 ring-blue' : 'border-border'
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-foreground">{st.styles[s.key].name}</span>
                {current?.style === s.key ? (
                  <span className="rounded-full bg-background px-2 py-0.5 text-xs text-muted">{st.current}</span>
                ) : null}
              </span>
              <span className="mt-1 block text-xs text-muted">{st.styles[s.key].description}</span>
              <span className="mt-2 flex gap-1" aria-hidden>
                {s.colors.map((c) => (
                  <Swatch key={c.key} swatch={c.swatch} size="sm" />
                ))}
              </span>
            </button>
          )
        })}
      </div>
      <div className="space-y-1">
        <span className="text-xs font-semibold text-foreground">{st.colorLabel}</span>
        <div className="flex flex-wrap gap-3" role="radiogroup" aria-label={st.colorLabel}>
          {colorsOf(value.style).map((c) => {
            const on = c.key === value.color
            const isCurrent = current?.style === value.style && current.color === c.key
            return (
              <button
                key={c.key}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={disabled}
                onClick={() => onChange({ style: value.style, color: c.key } as SiteStyle)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold text-foreground hover:bg-background disabled:opacity-50 ${
                  on ? 'border-blue ring-2 ring-blue' : 'border-border'
                }`}
              >
                <Swatch swatch={c.swatch} size="md" />
                {st.colors[c.key as keyof typeof st.colors]}
                {isCurrent ? <Check size={14} className="text-success" aria-label={st.current} /> : null}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/** A two-color dot: the color's background and accent, split on the diagonal. */
function Swatch({ swatch, size }: { swatch: readonly [string, string]; size: 'sm' | 'md' }) {
  return (
    <span
      className={`inline-block shrink-0 rounded-full border border-border ${size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'}`}
      style={{ background: `linear-gradient(135deg, ${swatch[0]} 50%, ${swatch[1]} 50%)` }}
    />
  )
}

/** A saved website's style: pick, then Save (shop.changed tells the website). */
function StyleSection({ site }: { site: SettingsSite }) {
  const { t } = useI18n()
  const st = t.storeSettings.websites.style
  const errorText = useErrorText()
  const router = useRouter()
  const [value, setValue] = useState<SiteStyle>(site.style)
  const [note, setNote] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const dirty = value.style !== site.style.style || value.color !== site.style.color

  const save = () => {
    setErr(null)
    setNote(null)
    start(async () => {
      const r = await saveSiteStyleAction(site.id, value)
      if (!r.ok) {
        setErr(errorText(r.error))
        return
      }
      setNote(st.saved)
      router.refresh()
    })
  }

  return (
    <div className="space-y-2 border-t border-border pt-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <PaintBrush size={16} /> {st.title}
      </h3>
      <StyleHelp />
      <StylePicker
        value={value}
        current={site.style}
        onChange={(v) => {
          setNote(null)
          setValue(v)
        }}
        disabled={pending}
      />
      <div className="flex items-center gap-2">
        <button type="button" className={plainBtn} disabled={pending || !dirty} onClick={save}>
          {pending ? t.storeSettings.websites.saving : st.save}
        </button>
        {dirty ? (
          <button type="button" className={plainBtn} disabled={pending} onClick={() => setValue(site.style)}>
            {t.storeSettings.websites.cancel}
          </button>
        ) : null}
      </div>
      {note ? <p className="text-xs text-muted">{note}</p> : null}
      {err ? <p className="text-sm text-danger">{err}</p> : null}
    </div>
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
