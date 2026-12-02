'use client'

import { useState } from 'react'
import { LockSimple } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import type { PublicStore } from '@/lib/tenant-resolver'

/** Shipping the shopper is told before paying (the server charges the same: online_order_quote). */
export function shippingFor(store: PublicStore, fulfillment: 'pickup' | 'ship', subtotal: number): number {
  return fulfillment === 'ship' && !(store.shipFreeOver != null && subtotal >= store.shipFreeOver) ? store.shipFlatRate : 0
}

/**
 * The checkout form of the online store: contact, pickup / shipping, address,
 * Pay. Used by the cart and by the live-sale pay page. It POSTs to `endpoint`
 * with `extraBody` + what the shopper typed, and follows the { url } it gets
 * back to Stripe; { error, fields } are shown in place. The parent owns
 * `fulfillment` because its order summary shows the shipping.
 */
export function CheckoutForm({
  store,
  endpoint,
  extraBody,
  fulfillment,
  onFulfillment,
  className,
  submitLabel,
  beforeSubmit,
}: {
  store: PublicStore
  endpoint: string
  extraBody?: Record<string, unknown>
  fulfillment: 'pickup' | 'ship'
  onFulfillment: (f: 'pickup' | 'ship') => void
  className?: string
  /** Replaces "Pay" (live pay page: "Continue with Zelle"). */
  submitLabel?: string
  /** Above the button (live pay page: Card / Zelle). */
  beforeSubmit?: React.ReactNode
}) {
  const { t, lang } = useI18n()
  const s = t.store
  const [form, setForm] = useState({ name: '', email: '', phone: '', line1: '', line2: '', city: '', state: '', postal: '' })
  const [error, setError] = useState<string | null>(null)
  const [badFields, setBadFields] = useState<Set<string>>(new Set())
  const [paying, setPaying] = useState(false)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function pay(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setBadFields(new Set())
    setPaying(true)
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...extraBody,
          name: form.name,
          email: form.email,
          phone: form.phone,
          language: lang,
          fulfillment,
          address:
            fulfillment === 'ship'
              ? { line1: form.line1, line2: form.line2, city: form.city, state: form.state, postal: form.postal }
              : null,
        }),
      })
      const json = (await res.json()) as { url?: string; error?: string; fields?: string[] }
      if (json.url) {
        window.location.assign(json.url)
        return
      }
      setBadFields(new Set(json.fields ?? []))
      const errs = s.errors as Record<string, string>
      setError(errs[json.error ?? 'generic'] ?? errs.generic)
    } catch {
      setError(s.errors.generic)
    }
    setPaying(false)
  }

  const input = (k: keyof typeof form, label: string, opts: { type?: string; field?: string; required?: boolean; auto?: string } = {}) => (
    <label className="block space-y-1 text-sm">
      <span className="font-semibold text-foreground">{label}</span>
      <input
        type={opts.type ?? 'text'}
        value={form[k]}
        onChange={set(k)}
        required={opts.required ?? true}
        autoComplete={opts.auto}
        className={`w-full rounded-xl border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none ${
          badFields.has(opts.field ?? k) ? 'border-danger' : 'border-border'
        }`}
      />
    </label>
  )

  return (
    <form onSubmit={pay} className={`space-y-5 rounded-xl border border-border bg-card p-5 ${className ?? ''}`}>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-foreground">{s.contact}</legend>
        {input('name', s.name, { auto: 'name' })}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {input('email', s.email, { type: 'email', auto: 'email' })}
          {input('phone', s.phone, { type: 'tel', required: false, auto: 'tel' })}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-foreground">{s.fulfillment}</legend>
        {store.pickupEnabled ? (
          <Choice checked={fulfillment === 'pickup'} onChange={() => onFulfillment('pickup')} title={s.pickup} help={s.pickupHelp} />
        ) : null}
        {store.shipEnabled ? (
          <Choice
            checked={fulfillment === 'ship'}
            onChange={() => onFulfillment('ship')}
            title={s.ship}
            help={store.shipFreeOver != null ? s.shipHelp.replace('{amount}', formatMoney(store.shipFreeOver)) : ''}
          />
        ) : null}
      </fieldset>

      {fulfillment === 'ship' ? (
        <fieldset className="space-y-3">
          {input('line1', s.address1, { field: 'address.line1', auto: 'address-line1' })}
          {input('line2', s.address2, { field: 'address.line2', required: false, auto: 'address-line2' })}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {input('city', s.city, { field: 'address.city', auto: 'address-level2' })}
            {input('state', s.state, { field: 'address.state', auto: 'address-level1' })}
            {input('postal', s.postal, { field: 'address.postal', auto: 'postal-code' })}
          </div>
        </fieldset>
      ) : null}

      {beforeSubmit}

      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <button
        type="submit"
        disabled={paying}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gold px-4 py-3 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
      >
        <LockSimple size={16} weight="bold" />
        {paying ? s.paying : (submitLabel ?? s.pay)}
      </button>
      <p className="text-xs text-muted">{s.payNote}</p>
    </form>
  )
}

/** Card or Zelle (patches/0170, 0172) — the cart and the live pay page. */
export function PayWithChoice({ value, onChange }: { value: 'card' | 'zelle'; onChange: (v: 'card' | 'zelle') => void }) {
  const { t } = useI18n()
  const l = t.store.live
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-foreground">{l.payWith}</legend>
      <Choice checked={value === 'card'} onChange={() => onChange('card')} title={l.payCard} help={l.payCardHelp} />
      <Choice checked={value === 'zelle'} onChange={() => onChange('zelle')} title={l.payZelle} help={l.payZelleHelp} />
    </fieldset>
  )
}

function Choice({ checked, onChange, title, help }: { checked: boolean; onChange: () => void; title: string; help: string }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${checked ? 'border-blue bg-blue/5' : 'border-border'}`}>
      <input type="radio" checked={checked} onChange={onChange} className="mt-1" />
      <span>
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        {help ? <span className="block text-xs text-muted">{help}</span> : null}
      </span>
    </label>
  )
}

/** One line of an order summary. */
export function SummaryRow({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={strong ? 'font-semibold text-foreground' : 'text-muted'}>{label}</dt>
      <dd className={`${strong ? 'font-mono text-base font-bold text-foreground' : muted ? 'text-xs text-muted' : 'font-mono text-foreground'}`}>
        {value}
      </dd>
    </div>
  )
}
