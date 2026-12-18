'use client'

import { useEffect, useState, useTransition } from 'react'
import { useI18n } from '@/lib/i18n/context'
import {
  loadWhatsappProfileAction,
  saveWhatsappProfileAction,
} from '@/app/(staff)/settings/communications/whatsapp-actions'
import { BUSINESS_VERTICALS, PROFILE_LIMITS, type BusinessProfile, type BusinessProfileField } from '@/lib/whatsapp/rules'

/**
 * Settings → Communications → WhatsApp → Business profile. Read from Meta when
 * shown, boxes Meta has empty pre-filled from the store's details in Sol, saved
 * to Meta through Kapso (whatsapp-actions.ts). Owner / chain_admin only.
 */

const inputCls =
  'block min-h-10 w-full rounded-md border border-border bg-card px-3 py-1.5 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10'

export function WhatsappBusinessProfile() {
  const { t } = useI18n()
  const p = t.whatsapp.profile
  const [state, setState] = useState<'loading' | { error: string } | { profile: BusinessProfile; filled: BusinessProfileField[]; picture: boolean }>('loading')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [saving, start] = useTransition()

  useEffect(() => {
    let live = true
    loadWhatsappProfileAction().then((r) => {
      if (!live) return
      setState(r.ok ? { profile: r.profile, filled: r.filled, picture: !!r.pictureUrl } : { error: p.errors[r.error] })
    })
    return () => {
      live = false
    }
  }, [p.errors])

  if (state === 'loading') return <p className="text-sm text-muted">{p.loading}</p>
  if ('error' in state) return <p className="text-sm text-danger">{state.error}</p>

  const prof = state.profile
  const set = (patch: Partial<BusinessProfile>) => setState({ ...state, profile: { ...prof, ...patch } })
  const site = (i: 0 | 1, v: string) => {
    const w = [prof.websites[0] ?? '', prof.websites[1] ?? '']
    w[i] = v
    set({ websites: w })
  }

  function save() {
    setMsg(null)
    start(async () => {
      const r = await saveWhatsappProfileAction({ ...prof, websites: prof.websites.filter((w) => w.trim()) })
      if (r.ok) setMsg({ ok: true, text: p.saved })
      else setMsg({ ok: false, text: r.error === 'invalid' ? p.errors[r.field] : p.errors[r.error] })
    })
  }

  const counter = (n: number, max: number) => (
    <span className="text-xs text-muted">{p.count.replace('{n}', String(n)).replace('{max}', String(max))}</span>
  )

  return (
    <div className="space-y-3 rounded-xl border border-border p-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{p.title}</h3>
        <p className="text-xs text-muted">{p.help}</p>
      </div>
      {state.filled.length > 0 ? <p className="rounded-lg bg-gold/10 px-3 py-2 text-xs text-foreground">{p.filled}</p> : null}

      <label className="block space-y-1">
        <span className="flex justify-between text-xs font-semibold text-text-secondary">
          {p.about} {counter(prof.about.length, PROFILE_LIMITS.about)}
        </span>
        <input value={prof.about} maxLength={PROFILE_LIMITS.about} onChange={(e) => set({ about: e.target.value })} className={inputCls} />
      </label>
      <label className="block space-y-1">
        <span className="flex justify-between text-xs font-semibold text-text-secondary">
          {p.description} {counter(prof.description.length, PROFILE_LIMITS.description)}
        </span>
        <textarea
          value={prof.description}
          maxLength={PROFILE_LIMITS.description}
          rows={3}
          onChange={(e) => set({ description: e.target.value })}
          className={inputCls}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-semibold text-text-secondary">{p.address}</span>
        <input value={prof.address} maxLength={PROFILE_LIMITS.address} onChange={(e) => set({ address: e.target.value })} className={inputCls} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-text-secondary">{p.email}</span>
          <input type="email" value={prof.email} maxLength={PROFILE_LIMITS.email} onChange={(e) => set({ email: e.target.value })} className={inputCls} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-text-secondary">{p.vertical}</span>
          <select value={prof.vertical} onChange={(e) => set({ vertical: e.target.value as BusinessProfile['vertical'] })} className={inputCls}>
            {BUSINESS_VERTICALS.map((v) => (
              <option key={v} value={v}>
                {p.verticals[v]}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-text-secondary">{p.website1}</span>
          <input type="url" placeholder="https://" value={prof.websites[0] ?? ''} onChange={(e) => site(0, e.target.value)} className={inputCls} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-text-secondary">{p.website2}</span>
          <input type="url" placeholder="https://" value={prof.websites[1] ?? ''} onChange={(e) => site(1, e.target.value)} className={inputCls} />
        </label>
      </div>
      <p className="text-xs text-muted">{state.picture ? p.pictureSet : p.picture}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          {saving ? p.saving : p.save}
        </button>
        {msg ? (
          <span role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
            {msg.text}
          </span>
        ) : null}
      </div>
    </div>
  )
}
