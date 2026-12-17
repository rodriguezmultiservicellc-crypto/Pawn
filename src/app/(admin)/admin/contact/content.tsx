'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { FloppyDisk } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { SOCIAL_KEYS, SOCIAL_LABELS, type PlatformContact } from '@/lib/platform/contact'
import { CRM_INPUT } from '../crm/LeadForm'
import {
  makeContactApiKeyAction,
  removePlatformLogoAction,
  revokeContactApiKeyAction,
  savePlatformContactAction,
  uploadPlatformLogoAction,
} from './actions'

/** The key Sol's marketing websites read this contact with (GET /api/tocoloro/v1/contact). */
function WebsiteKeyCard({ websiteKey }: { websiteKey: { hint: string; createdAt: string | null } | null }) {
  const { t } = useI18n()
  const c = t.platformContact.websiteKey
  const router = useRouter()
  const [busy, start] = useTransition()
  const [shown, setShown] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)

  const make = () => {
    if (websiteKey && !window.confirm(c.replaceConfirm)) return
    setFailed(false)
    setCopied(false)
    start(async () => {
      const r = await makeContactApiKeyAction()
      if (r.ok) setShown(r.key)
      else setFailed(true)
      router.refresh()
    })
  }
  const revoke = () => {
    if (!window.confirm(c.revokeConfirm)) return
    setFailed(false)
    start(async () => {
      const r = await revokeContactApiKeyAction()
      if (!r.ok) setFailed(true)
      setShown(null)
      router.refresh()
    })
  }

  return (
    <section className="max-w-2xl space-y-3 rounded-xl border border-border bg-card p-5">
      <h2 className="text-base font-semibold text-foreground">{c.title}</h2>
      <p className="text-sm text-muted">{c.help}</p>
      <p className="text-sm text-foreground">
        {websiteKey
          ? c.has.replace('{hint}', websiteKey.hint).replace('{date}', websiteKey.createdAt ? websiteKey.createdAt.slice(0, 10) : '—')
          : c.none}
      </p>
      {shown ? (
        <div className="rounded-xl border border-warning/40 bg-warning/10 p-3">
          <p className="text-sm font-semibold text-foreground">{c.shownOnce}</p>
          <p className="mt-2 break-all font-mono text-sm text-foreground">{shown}</p>
          <button
            type="button"
            className="mt-2 rounded-xl border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-background"
            onClick={() => {
              void navigator.clipboard.writeText(shown).then(() => setCopied(true))
            }}
          >
            {copied ? c.copied : c.copy}
          </button>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={make} className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50">
          {busy ? c.working : websiteKey ? c.replace : c.make}
        </button>
        {websiteKey ? (
          <button type="button" disabled={busy} onClick={revoke} className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50">
            {c.revoke}
          </button>
        ) : null}
      </div>
      {failed ? <p role="alert" className="text-sm text-danger">{c.failed}</p> : null}
    </section>
  )
}

/** Sol's own logo: shown, replaced or removed (PNG / JPEG, up to 1 MB). */
function LogoCard({ logo }: { logo: string | null }) {
  const { t } = useI18n()
  const c = t.platformContact.logo
  const router = useRouter()
  const [busy, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const upload = (file: File | undefined) => {
    if (!file) return
    setMsg(null)
    const fd = new FormData()
    fd.set('logo', file)
    start(async () => {
      const r = await uploadPlatformLogoAction(fd)
      setMsg(r.ok ? { ok: true, text: c.saved } : { ok: false, text: c.errors[r.error] })
      router.refresh()
    })
  }
  const remove = () => {
    if (!window.confirm(c.removeConfirm)) return
    setMsg(null)
    start(async () => {
      const r = await removePlatformLogoAction()
      setMsg(r.ok ? { ok: true, text: c.removed } : { ok: false, text: c.errors[r.error] })
      router.refresh()
    })
  }

  return (
    <section className="max-w-2xl space-y-3 rounded-xl border border-border bg-card p-5">
      <h2 className="text-base font-semibold text-foreground">{c.title}</h2>
      <p className="text-sm text-muted">{c.help}</p>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex h-24 w-40 items-center justify-center rounded-xl border border-border bg-white p-2">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element -- a data URI from the private bucket
            <img src={logo} alt="" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-xs text-muted">{c.none}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2">
            {busy ? c.working : logo ? c.replace : c.upload}
            <input
              type="file"
              accept="image/png,image/jpeg"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                upload(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
          {logo ? (
            <button type="button" disabled={busy} onClick={remove} className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50">
              {c.remove}
            </button>
          ) : null}
        </div>
      </div>
      {msg ? <p role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
    </section>
  )
}

export default function ContactContent({
  initial,
  logo,
  websiteKey,
}: {
  initial: PlatformContact
  logo: string | null
  websiteKey: { hint: string; createdAt: string | null } | null
}) {
  const { t } = useI18n()
  const c = t.platformContact
  const router = useRouter()
  const [v, setV] = useState<PlatformContact>(initial)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, start] = useTransition()
  const set = (k: keyof PlatformContact, val: string) => setV((p) => ({ ...p, [k]: val }))
  const label = 'mb-1 block text-xs font-semibold text-text-secondary'
  const hint = 'mt-1 block text-[11px] text-muted'

  function save() {
    setMsg(null)
    start(async () => {
      const res = await savePlatformContactAction(v)
      if (!res.ok) {
        setMsg({ ok: false, text: c.errors[res.error] })
        return
      }
      setMsg({ ok: true, text: c.saved })
      router.refresh()
    })
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{c.title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">{c.subtitle}</p>
      </header>

      <LogoCard logo={logo} />

      <section className="max-w-2xl rounded-xl border border-border bg-card p-5">
        <h2 className="text-base font-semibold text-foreground">{c.label.title}</h2>
        <p className="mt-1 text-sm text-muted">{c.label.help}</p>
        <a
          href="/api/admin/crm-label?who=from"
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-block rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2"
        >
          {c.label.print}
        </a>
      </section>

      <form
        className="max-w-2xl space-y-4 rounded-xl border border-border bg-card p-5"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <label className="block md:col-span-2">
            <span className={label}>{c.company}</span>
            <input maxLength={120} value={v.company} onChange={(e) => set('company', e.target.value)} className={CRM_INPUT} />
          </label>
          <label className="block">
            <span className={label}>{c.email}</span>
            <input type="email" maxLength={200} value={v.email} onChange={(e) => set('email', e.target.value)} className={CRM_INPUT} />
            <span className={hint}>{c.emailHint}</span>
          </label>
          <label className="block">
            <span className={label}>{c.phone}</span>
            <input type="tel" maxLength={40} value={v.phone} onChange={(e) => set('phone', e.target.value)} className={CRM_INPUT} />
          </label>
          <label className="block">
            <span className={label}>{c.whatsapp}</span>
            <input type="tel" maxLength={40} value={v.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} className={CRM_INPUT} />
            <span className={hint}>{c.whatsappHint}</span>
          </label>
          <label className="block">
            <span className={label}>{c.website}</span>
            <input type="url" maxLength={300} value={v.website} onChange={(e) => set('website', e.target.value)} placeholder="https://" className={CRM_INPUT} />
          </label>
        </div>

        <fieldset className="border-t border-border pt-4">
          <legend className="text-sm font-bold text-foreground">{c.address}</legend>
          <div className="mt-2 grid gap-4 md:grid-cols-6">
            <label className="block md:col-span-4">
              <span className={label}>{c.street}</span>
              <input maxLength={120} autoComplete="address-line1" value={v.street} onChange={(e) => set('street', e.target.value)} className={CRM_INPUT} />
            </label>
            <label className="block md:col-span-2">
              <span className={label}>{c.street2}</span>
              <input maxLength={80} autoComplete="address-line2" value={v.street2} onChange={(e) => set('street2', e.target.value)} className={CRM_INPUT} />
            </label>
            <label className="block md:col-span-3">
              <span className={label}>{c.city}</span>
              <input maxLength={80} autoComplete="address-level2" value={v.city} onChange={(e) => set('city', e.target.value)} className={CRM_INPUT} />
            </label>
            <label className="block md:col-span-1">
              <span className={label}>{c.state}</span>
              <input
                maxLength={2}
                autoComplete="address-level1"
                value={v.state}
                onChange={(e) => set('state', e.target.value.toUpperCase())}
                placeholder="FL"
                className={CRM_INPUT}
              />
            </label>
            <label className="block md:col-span-2">
              <span className={label}>{c.postal}</span>
              <input maxLength={10} inputMode="numeric" autoComplete="postal-code" value={v.postal} onChange={(e) => set('postal', e.target.value)} className={CRM_INPUT} />
            </label>
          </div>
          <p className={hint}>{c.addressHint}</p>
        </fieldset>

        <fieldset className="border-t border-border pt-4">
          <legend className="text-sm font-bold text-foreground">{c.socials}</legend>
          <p className="mb-3 text-[11px] text-muted">{c.socialHint}</p>
          <div className="grid gap-4 md:grid-cols-2">
            {SOCIAL_KEYS.map((k) => (
              <label key={k} className="block">
                <span className={label}>{SOCIAL_LABELS[k]}</span>
                <input type="url" maxLength={300} value={v[k]} onChange={(e) => set(k, e.target.value)} placeholder="https://" className={CRM_INPUT} />
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
          >
            <FloppyDisk size={15} /> {busy ? c.saving : c.save}
          </button>
          {msg ? <span className={`text-xs ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</span> : null}
        </div>
      </form>
      <WebsiteKeyCard websiteKey={websiteKey} />
    </div>
  )
}
