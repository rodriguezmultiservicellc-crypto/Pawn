'use client'

/**
 * The heart on Sol's own online store (patches/0279). The shopper gives an
 * email and / or phone once (kept in this browser with the hearted pieces);
 * the piece goes to the shop's Sales CRM. Taking the heart off removes it.
 */

import { useEffect, useState, useTransition } from 'react'
import { Heart } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { heartPieceAction } from '@/app/(public)/s/[slug]/catalog/[sku]/wish-actions'

type Saved = { contact: { email?: string; phone?: string; name?: string } | null; skus: string[] }

const keyOf = (slug: string) => `sol.hearts.${slug}`

function readSaved(slug: string): Saved {
  try {
    const v = JSON.parse(window.localStorage.getItem(keyOf(slug)) ?? 'null') as Saved | null
    if (v && Array.isArray(v.skus)) return { contact: v.contact ?? null, skus: v.skus.filter((s) => typeof s === 'string') }
  } catch {
    // ignore a broken entry
  }
  return { contact: null, skus: [] }
}

function writeSaved(slug: string, s: Saved) {
  try {
    window.localStorage.setItem(keyOf(slug), JSON.stringify(s))
  } catch {
    // private mode: the heart still went to the shop
  }
}

export function HeartButton({ slug, sku }: { slug: string; sku: string }) {
  const { t, lang } = useI18n()
  const d = t.catalog.heart
  const [saved, setSaved] = useState<Saved>({ contact: null, skus: [] })
  const [asking, setAsking] = useState(false)
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [pending, start] = useTransition()

  useEffect(() => {
    // localStorage exists only in the browser: read it after the page is drawn.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaved(readSaved(slug))
  }, [slug])

  const hearted = saved.skus.includes(sku)

  const send = (contact: NonNullable<Saved['contact']>, on: boolean) =>
    start(async () => {
      setError(null)
      const r = await heartPieceAction({ slug, sku, ...contact, language: lang === 'es' ? 'es' : 'en', on })
      if (!r.ok) {
        setError(d.errors[r.error])
        return
      }
      const skus = on ? [...new Set([...saved.skus, sku])] : saved.skus.filter((s) => s !== sku)
      const next = { contact, skus }
      setSaved(next)
      writeSaved(slug, next)
      setAsking(false)
      setDone(on)
    })

  const onPress = () => {
    if (hearted && saved.contact) return send(saved.contact, false)
    if (saved.contact) return send(saved.contact, true)
    setAsking(true)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const contact = {
      ...(email.trim() ? { email: email.trim() } : {}),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(name.trim() ? { name: name.trim() } : {}),
    }
    if (!contact.email && !contact.phone) {
      setError(d.errors.invalid)
      return
    }
    send(contact, true)
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={onPress}
        disabled={pending}
        aria-pressed={hearted}
        className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground hover:bg-background disabled:opacity-60"
      >
        <Heart size={16} weight={hearted ? 'fill' : 'regular'} className={hearted ? 'text-danger' : ''} />
        {hearted ? d.saved : d.save}
      </button>
      {asking ? (
        <form onSubmit={submit} className="space-y-2 rounded-md border border-border bg-card p-3 text-sm">
          <p className="text-text-secondary">{d.ask}</p>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={d.email} autoComplete="email" maxLength={254} className="h-10 w-full rounded-md border border-border bg-background px-3" />
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={d.phone} autoComplete="tel" maxLength={30} className="h-10 w-full rounded-md border border-border bg-background px-3" />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={d.name} autoComplete="name" maxLength={120} className="h-10 w-full rounded-md border border-border bg-background px-3" />
          <p className="text-xs text-muted">{d.consent}</p>
          <div className="flex gap-2">
            <button type="submit" disabled={pending} className="rounded-md bg-gold px-4 py-2 font-medium text-navy hover:bg-gold-2 disabled:opacity-60">
              {d.submit}
            </button>
            <button type="button" onClick={() => setAsking(false)} className="rounded-md border border-border px-4 py-2">
              {d.cancel}
            </button>
          </div>
        </form>
      ) : null}
      {done && !asking ? <p className="text-xs text-success">{d.thanks}</p> : null}
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </div>
  )
}
