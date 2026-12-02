'use client'

import { useState, useTransition } from 'react'
import { useI18n } from '@/lib/i18n/context'
import { CRM_PRIORITIES, CRM_SOURCES } from '@/lib/crm/model'
import type { CrmOwner } from '@/lib/crm/server'
import type { CrmLeadInput } from './actions'

export const CRM_INPUT =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'

/** An ISO time → the value a datetime-local input shows (the viewer's clock). */
export function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** A datetime-local value → ISO (UTC), or null when blank. */
export function fromLocalInput(v: string): string | null {
  if (!v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export type LeadFormValues = {
  company_name: string
  contact_name: string
  contact_title: string
  phone: string
  email: string
  website: string
  address: string
  city: string
  state: string
  zip: string
  source: string
  priority: string
  owner_id: string
  estimated_value: string
  expected_close_date: string
  next_follow_up_at: string
  do_not_contact: boolean
  tags: string
  notes: string
}

export const EMPTY_LEAD: LeadFormValues = {
  company_name: '', contact_name: '', contact_title: '', phone: '', email: '', website: '',
  address: '', city: '', state: 'FL', zip: '', source: 'manual', priority: 'normal', owner_id: '',
  estimated_value: '', expected_close_date: '', next_follow_up_at: '', do_not_contact: false, tags: '', notes: '',
}

export function toLeadInput(v: LeadFormValues): CrmLeadInput {
  return {
    ...v,
    source: v.source as CrmLeadInput['source'],
    priority: v.priority as CrmLeadInput['priority'],
    owner_id: v.owner_id || null,
    next_follow_up_at: fromLocalInput(v.next_follow_up_at),
    tags: v.tags.split(',').map((x) => x.trim()).filter(Boolean),
  }
}

/** Company + contact + deal fields; the parent decides what Save does. */
export function LeadForm({
  initial,
  owners,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: LeadFormValues
  owners: CrmOwner[]
  submitLabel: string
  onSubmit: (input: CrmLeadInput) => Promise<{ ok: boolean }>
  onCancel?: () => void
}) {
  const { t } = useI18n()
  const c = t.crm
  const [v, setV] = useState(initial)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const set = <K extends keyof LeadFormValues>(k: K, val: LeadFormValues[K]) => setV((p) => ({ ...p, [k]: val }))

  const field = (k: Exclude<keyof LeadFormValues, 'do_not_contact'>, label: string, type = 'text') => (
    <label className="block space-y-1 text-sm">
      <span className="font-semibold text-foreground">{label}</span>
      <input type={type} value={v[k]} onChange={(e) => set(k, e.target.value)} className={CRM_INPUT} />
    </label>
  )

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        setMsg(null)
        start(async () => {
          const r = await onSubmit(toLeadInput(v))
          setMsg(r.ok ? { ok: true, text: c.saved } : { ok: false, text: c.saveFailed })
        })
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm sm:col-span-2">
          <span className="font-semibold text-foreground">{c.companyName}</span>
          <input required value={v.company_name} onChange={(e) => set('company_name', e.target.value)} className={CRM_INPUT} />
        </label>
        {field('contact_name', c.contactName)}
        {field('contact_title', c.contactTitle)}
        {field('phone', c.phone, 'tel')}
        {field('email', c.email, 'email')}
        {field('website', c.website)}
        {field('address', c.address)}
        {field('city', c.city)}
        <div className="grid grid-cols-2 gap-3">
          {field('state', c.state)}
          {field('zip', c.zip)}
        </div>
        <label className="block space-y-1 text-sm">
          <span className="font-semibold text-foreground">{c.source}</span>
          <select value={v.source} onChange={(e) => set('source', e.target.value)} className={CRM_INPUT}>
            {CRM_SOURCES.map((s) => (
              <option key={s} value={s}>{c.sources[s]}</option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-semibold text-foreground">{c.priority}</span>
          <select value={v.priority} onChange={(e) => set('priority', e.target.value)} className={CRM_INPUT}>
            {CRM_PRIORITIES.map((p) => (
              <option key={p} value={p}>{c.priorities[p]}</option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-semibold text-foreground">{c.owner}</span>
          <select value={v.owner_id} onChange={(e) => set('owner_id', e.target.value)} className={CRM_INPUT}>
            <option value="">{c.unassigned}</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </label>
        {field('estimated_value', c.estimatedValue, 'number')}
        {field('expected_close_date', c.expectedClose, 'date')}
        {field('next_follow_up_at', c.nextFollowUp, 'datetime-local')}
        <label className="block space-y-1 text-sm sm:col-span-2">
          <span className="font-semibold text-foreground">{c.tags}</span>
          <input value={v.tags} onChange={(e) => set('tags', e.target.value)} className={CRM_INPUT} />
        </label>
        <label className="block space-y-1 text-sm sm:col-span-2">
          <span className="font-semibold text-foreground">{c.notes}</span>
          <textarea rows={4} maxLength={8000} value={v.notes} onChange={(e) => set('notes', e.target.value)} className={CRM_INPUT} />
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <input type="checkbox" checked={v.do_not_contact} onChange={(e) => set('do_not_contact', e.target.checked)} />
          {c.doNotContact}
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          {submitLabel}
        </button>
        {onCancel ? (
          <button type="button" onClick={onCancel} className="rounded-xl border border-border px-4 py-2 text-sm font-semibold text-foreground hover:bg-background">
            {c.cancel}
          </button>
        ) : null}
        {msg ? <span className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</span> : null}
      </div>
    </form>
  )
}
