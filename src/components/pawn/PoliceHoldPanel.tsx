'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Siren } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { PoliceHold } from '@/lib/pawn/police-hold'
import { placePoliceHoldAction, releasePoliceHoldAction } from '@/app/(staff)/pawn/[id]/police-hold-actions'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

const inputCls =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'

export function PoliceHoldPanel({
  loanId,
  holds,
  items,
  canPlace,
  canRelease,
}: {
  loanId: string
  holds: PoliceHold[]
  items: Array<{ id: string; label: string }>
  canPlace: boolean
  canRelease: boolean
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const h = t.pawn.policeHold
  const errs = h.errors as Record<string, string>
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [v, setV] = useState({ agency: '', badge: '', officer: '', caseNumber: '', itemId: '', notes: '' })
  const [releasing, setReleasing] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const active = holds.filter((x) => !x.releasedAt)
  const itemLabel = (id: string | null) => items.find((i) => i.id === id)?.label ?? null

  return (
    <section className={`space-y-3 rounded-xl border p-5 ${active.length > 0 ? 'border-danger/40 bg-danger/5' : 'border-border bg-card'}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Siren size={18} className={active.length > 0 ? 'text-danger' : 'text-muted'} weight={active.length > 0 ? 'fill' : 'regular'} />
        <h2 className="flex-1 text-sm font-semibold text-foreground">{h.title}</h2>
        {canPlace && !open ? (
          <button type="button" onClick={() => setOpen(true)} className="rounded-xl border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground hover:border-danger">
            {h.place}
          </button>
        ) : null}
      </div>

      {active.length > 0 ? <p className="text-sm font-semibold text-danger">{h.activeNote}</p> : null}

      {holds.length > 0 ? (
        <ul className="space-y-2 text-sm">
          {holds.map((x) => (
            <li key={x.id} className="rounded-xl border border-border bg-card px-3 py-2">
              <p className="font-semibold text-foreground">
                {x.agency} · {h.badge} {x.badge}
                {x.officer ? ` · ${x.officer}` : ''}
                {x.caseNumber ? ` · ${h.caseNumber} ${x.caseNumber}` : ''}
              </p>
              {itemLabel(x.itemId) ? <p className="text-xs text-muted">{h.item}: {itemLabel(x.itemId)}</p> : null}
              {x.notes ? <p className="text-xs text-muted">{x.notes}</p> : null}
              <p className="text-xs text-muted">
                {h.placedOn.replace('{date}', shortDateTime(x.placedAt, timeZone))}
                {x.releasedAt ? ` · ${h.releasedOn.replace('{date}', shortDateTime(x.releasedAt, timeZone))}: ${x.releaseReason ?? ''}` : ''}
              </p>
              {!x.releasedAt && canRelease ? (
                releasing === x.id ? (
                  <form
                    className="mt-2 flex flex-wrap gap-2"
                    onSubmit={(e) => {
                      e.preventDefault()
                      setError(null)
                      start(async () => {
                        const r = await releasePoliceHoldAction({ holdId: x.id, reason })
                        if (!r.ok) setError(errs[r.error] ?? errs.generic)
                        else {
                          setReleasing(null)
                          setReason('')
                          router.refresh()
                        }
                      })
                    }}
                  >
                    <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} placeholder={h.releaseReason} className={`${inputCls} min-w-[14rem] flex-1`} />
                    <button type="submit" disabled={pending} className="rounded-xl bg-navy px-3 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50">{h.release}</button>
                    <button type="button" onClick={() => setReleasing(null)} className="rounded-xl border border-border px-3 py-2 text-sm text-foreground">{h.cancel}</button>
                  </form>
                ) : (
                  <button type="button" onClick={() => setReleasing(x.id)} className="mt-1 text-xs font-semibold text-blue hover:text-blue-2">{h.release}</button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {open ? (
        <form
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            setError(null)
            start(async () => {
              const r = await placePoliceHoldAction({ loanId, ...v })
              if (!r.ok) setError(errs[r.error] ?? errs.generic)
              else {
                setOpen(false)
                setV({ agency: '', badge: '', officer: '', caseNumber: '', itemId: '', notes: '' })
                router.refresh()
              }
            })
          }}
        >
          <label className="block space-y-1 text-sm sm:col-span-2">
            <span className="font-semibold text-foreground">{h.agency} *</span>
            <input required minLength={2} value={v.agency} onChange={(e) => setV({ ...v, agency: e.target.value })} placeholder={h.agencyHint} className={inputCls} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-semibold text-foreground">{h.badge} *</span>
            <input required value={v.badge} onChange={(e) => setV({ ...v, badge: e.target.value })} className={`${inputCls} font-mono`} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-semibold text-foreground">{h.officer}</span>
            <input value={v.officer} onChange={(e) => setV({ ...v, officer: e.target.value })} className={inputCls} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-semibold text-foreground">{h.caseNumber}</span>
            <input value={v.caseNumber} onChange={(e) => setV({ ...v, caseNumber: e.target.value })} className={`${inputCls} font-mono`} />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-semibold text-foreground">{h.item}</span>
            <select value={v.itemId} onChange={(e) => setV({ ...v, itemId: e.target.value })} className={inputCls}>
              <option value="">{h.wholeTicket}</option>
              {items.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
            </select>
          </label>
          <label className="block space-y-1 text-sm sm:col-span-2">
            <span className="font-semibold text-foreground">{h.notes}</span>
            <textarea rows={2} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} className={inputCls} />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" disabled={pending} className="rounded-xl bg-danger px-4 py-2 text-sm font-bold text-white hover:brightness-110 disabled:opacity-50">{h.confirmPlace}</button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-xl border border-border px-4 py-2 text-sm text-foreground">{h.cancel}</button>
          </div>
        </form>
      ) : null}

      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </section>
  )
}
