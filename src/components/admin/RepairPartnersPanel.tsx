'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import type { PartnershipView, StoreChoice } from '@/lib/repair/partners-server'
import {
  createRepairPartnershipAction,
  endRepairPartnershipAction,
} from '@/app/(admin)/admin/tenants/[id]/repair-partner-actions'

const inputCls = 'w-full rounded-xl border bg-background px-4 py-2.5 text-sm text-foreground outline-none transition-colors focus:border-blue'
const btnCls = 'rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50'
const outlineCls = 'rounded-xl border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50'

/**
 * Admin > Tenants > a store > Modules: Repair partners (patches/0334, D4).
 * Sol's superadmin connects this store to another Sol store, either way:
 * this store SENDS its repairs there, or DOES repairs for it.
 */
export function RepairPartnersPanel({ tenantId, partnerships, choices }: { tenantId: string; partnerships: PartnershipView[]; choices: StoreChoice[] }) {
  const { t } = useI18n()
  const x = t.repairPartners.admin
  const router = useRouter()
  const [pending, start] = useTransition()
  const [dir, setDir] = useState<'sends' | 'works'>('sends')
  const [other, setOther] = useState('')
  const [error, setError] = useState<string | null>(null)
  const errText = (code: string) => (t.repairPartners.errors as Record<string, string>)[code] ?? t.repairPartners.errors.failed

  function connect() {
    setError(null)
    if (!other) return setError(x.pickStore)
    start(async () => {
      const r = dir === 'sends' ? await createRepairPartnershipAction(tenantId, other) : await createRepairPartnershipAction(other, tenantId)
      if (!r.ok) return setError(errText(r.error))
      setOther('')
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <h2 className="mb-1 font-semibold text-navy">{x.title}</h2>
      <p className="mb-3 text-sm text-text-secondary">{x.help}</p>
      {partnerships.length === 0 ? <p className="text-sm text-text-secondary">{x.none}</p> : null}
      <ul className="divide-y divide-border">
        {partnerships.map((p) => (
          <PartnershipRow key={p.id} tenantId={tenantId} p={p} errText={errText} />
        ))}
      </ul>
      <div className="mt-4 space-y-2 rounded-xl border border-border bg-background p-3">
        <h3 className="text-sm font-semibold text-foreground">{x.addTitle}</h3>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" checked={dir === 'sends'} onChange={() => setDir('sends')} />
            {x.dirSends}
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" checked={dir === 'works'} onChange={() => setDir('works')} />
            {x.dirWorks}
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={other} onChange={(e) => setOther(e.target.value)} className={`${inputCls} max-w-sm`}>
            <option value="">{x.pickStore}</option>
            {choices.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button type="button" disabled={pending} onClick={connect} className={btnCls}>
            {pending ? x.saving : x.connect}
          </button>
        </div>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  )
}

function PartnershipRow({ tenantId, p, errText }: { tenantId: string; p: PartnershipView; errText: (c: string) => string }) {
  const { t } = useI18n()
  const x = t.repairPartners.admin
  const router = useRouter()
  const [pending, start] = useTransition()
  const [ending, setEnding] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const label = p.storeId === tenantId ? x.sendsTo.replace('{name}', p.workshop) : x.worksFor.replace('{name}', p.store)

  function end() {
    setError(null)
    if (reason.trim().length < 3) return setError(errText('repair_partner_reason_required'))
    start(async () => {
      const r = await endRepairPartnershipAction(p.id, reason)
      if (!r.ok) return setError(errText(r.error))
      setEnding(false)
      router.refresh()
    })
  }

  return (
    <li className={`py-2 text-sm ${p.endedAt ? 'text-text-secondary' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{label}</span>
        <span className="text-text-secondary">{p.createdAt.slice(0, 10)}</span>
        {p.pausedAt && !p.endedAt ? <span className="rounded-md bg-warning/10 px-2 py-0.5 text-xs font-semibold text-warning">{x.pausedTag}</span> : null}
        {p.endedAt ? <span>{x.endedTag.replace('{d}', p.endedAt.slice(0, 10)).replace('{why}', p.endReason ?? '')}</span> : null}
        {!p.endedAt && !ending ? (
          <button type="button" onClick={() => setEnding(true)} className={`${outlineCls} ml-auto`}>
            {x.end}
          </button>
        ) : null}
      </div>
      {ending ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input value={reason} maxLength={500} placeholder={x.endReason} onChange={(e) => setReason(e.target.value)} className={`${inputCls} max-w-sm`} />
          <button type="button" disabled={pending} onClick={end} className={btnCls}>
            {x.endConfirm}
          </button>
          <button type="button" disabled={pending} onClick={() => setEnding(false)} className={outlineCls}>
            {t.sendout.cancel}
          </button>
        </div>
      ) : null}
      {error ? <p className="mt-1 text-danger">{error}</p> : null}
    </li>
  )
}
