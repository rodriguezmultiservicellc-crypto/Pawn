'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { WORKSHOP_MODES, sendoutDue, type WorkshopMode } from '@/lib/repair/sendout'
import type { BagCandidate, OpenSendoutRow, RecentBag, WorkshopView } from '@/lib/repair/sendout-server'
import { BagForm } from './bag-form'
import { saveWorkshopAction, setVendorWorkshopAction, setWorkshopModeAction } from '../sendout-actions'

export default function WorkshopsContent({
  open,
  workshops,
  otherVendors,
  mode,
  today,
  canManage,
  candidates,
  bags,
}: {
  candidates: BagCandidate[]
  bags: RecentBag[]
  open: OpenSendoutRow[]
  workshops: WorkshopView[]
  otherVendors: Array<{ id: string; name: string }>
  mode: WorkshopMode
  today: string
  canManage: boolean
}) {
  const { t } = useI18n()
  const x = t.sendout.page
  const [bagging, setBagging] = useState(false)
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{x.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.subtitle}</p>
        </div>
        {!bagging && workshops.some((w) => w.isActive) ? (
          <button type="button" onClick={() => setBagging(true)} className={PRIMARY_BTN}>
            {t.sendout.bag.open}
          </button>
        ) : null}
      </header>

      {bagging ? <BagForm workshops={workshops} candidates={candidates} onClose={() => setBagging(false)} /> : null}

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <h2 className="px-4 pt-3 font-semibold text-foreground">{x.outTitle}</h2>
        {open.length === 0 ? (
          <p className="px-4 py-4 text-sm text-text-secondary">{x.outNone}</p>
        ) : (
          <table className="mt-2 w-full min-w-[820px] text-sm">
            <thead className="bg-background">
              <tr className="text-left">
                {[x.colNumber, x.colTicket, x.colEnvelope, x.colWorkshop, x.colItems, x.colSent, x.colBack].map((h) => (
                  <th key={h} className={`${LABEL} px-4 py-2`}>
                    {h}
                  </th>
                ))}
                <th className={`${LABEL} px-4 py-2 text-right`}>{x.colQuote}</th>
              </tr>
            </thead>
            <tbody>
              {open.map((r) => {
                const late = sendoutDue(r.expectedBack, today) === 'late'
                return (
                  <tr key={r.id} className="border-t border-border hover:bg-background">
                    <td className="px-4 py-2 font-mono font-bold">{r.number}</td>
                    <td className="px-4 py-2">
                      <Link href={`/repair/${r.ticketId}`} className="font-mono font-bold text-blue hover:underline">
                        {r.ticketNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-2 font-mono">{r.trackingNumber ?? '—'}</td>
                    <td className="px-4 py-2 font-semibold text-foreground">{r.vendor}</td>
                    <td className="px-4 py-2">{r.itemCount}</td>
                    <td className="px-4 py-2 text-text-secondary">{r.sentAt.slice(0, 10)}</td>
                    <td className={`px-4 py-2 ${late ? 'font-semibold text-danger' : ''}`}>
                      {r.expectedBack ?? '—'}
                      {late ? ` · ${t.sendout.late}` : ''}
                    </td>
                    <td className="px-4 py-2 text-right font-mono">{r.quote != null ? formatMoney(r.quote) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      {bags.length > 0 ? (
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="font-semibold text-foreground">{t.sendout.bag.recent}</h2>
          <div className="mt-2 divide-y divide-border">
            {bags.map((b) => (
              <div key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5 text-sm">
                <Link href={`/repair/workshops/bags/${b.id}`} className="w-28 font-mono font-bold text-blue hover:underline">
                  {b.number}
                </Link>
                <span className="w-56 truncate font-semibold text-foreground">{b.vendor}</span>
                <span className="text-text-secondary">{b.createdAt.slice(0, 10)}</span>
                <span className={b.out > 0 ? 'font-semibold text-info' : 'text-text-secondary'}>
                  {t.sendout.bag.counts.replace('{out}', String(b.out)).replace('{n}', String(b.total))}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <WorkshopsCard workshops={workshops} otherVendors={otherVendors} />
      <ModeCard mode={mode} canManage={canManage} />
    </div>
  )
}

function WorkshopsCard({ workshops, otherVendors }: { workshops: WorkshopView[]; otherVendors: Array<{ id: string; name: string }> }) {
  const { t } = useI18n()
  const x = t.sendout.page
  const router = useRouter()
  const [editing, setEditing] = useState<WorkshopView | 'new' | null>(null)
  const [vendorId, setVendorId] = useState('')
  const [pending, start] = useTransition()

  function toggle(w: WorkshopView | { id: string }, on: boolean) {
    start(async () => {
      await setVendorWorkshopAction(w.id, on)
      setVendorId('')
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-foreground">{x.workshopsTitle}</h2>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.workshopsHelp}</p>
        </div>
        {editing ? null : (
          <button type="button" onClick={() => setEditing('new')} className={OUTLINE_BTN}>
            {x.addWorkshop}
          </button>
        )}
      </div>
      {editing ? (
        <WorkshopForm workshop={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />
      ) : null}
      {workshops.length === 0 ? <p className="mt-3 text-sm text-text-secondary">{x.noWorkshops}</p> : null}
      <div className="mt-3 divide-y divide-border">
        {workshops.map((w) => (
          <div key={w.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
            <span className={`w-56 font-semibold ${w.isActive ? 'text-foreground' : 'text-text-secondary'}`}>{w.name}</span>
            <span className="text-text-secondary">{[w.contactName, w.phone, w.email].filter(Boolean).join(' · ') || '—'}</span>
            <span className="text-text-secondary">{w.turnaroundDays ? x.daysShort.replace('{n}', String(w.turnaroundDays)) : ''}</span>
            <span className="text-text-secondary">{w.netDays ? x.payShort.replace('{n}', String(w.netDays)) : x.payOnReturn}</span>
            {!w.isActive ? <span className="rounded-md bg-background px-2 py-0.5 text-xs text-text-secondary">{x.notUsed}</span> : null}
            <span className="ml-auto flex gap-2">
              <button type="button" onClick={() => setEditing(w)} className={`${OUTLINE_BTN} h-9 px-3`}>
                {x.editWorkshop}
              </button>
              <button type="button" disabled={pending} onClick={() => toggle(w, false)} className={`${OUTLINE_BTN} h-9 px-3`}>
                {x.stopUsing}
              </button>
            </span>
          </div>
        ))}
      </div>
      {otherVendors.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-border pt-3">
          <label className="block w-72">
            <span className={`block ${LABEL}`}>{x.markVendorLabel}</span>
            <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className={`${INPUT} mt-1`}>
              <option value="">{x.pickVendor}</option>
              {otherVendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <button type="button" disabled={pending || !vendorId} onClick={() => toggle({ id: vendorId }, true)} className={OUTLINE_BTN}>
            {x.markVendorBtn}
          </button>
        </div>
      ) : null}
    </section>
  )
}

function WorkshopForm({ workshop, onDone }: { workshop: WorkshopView | null; onDone: () => void }) {
  const { t } = useI18n()
  const x = t.sendout.page
  const router = useRouter()
  const [pending, start] = useTransition()
  const [name, setName] = useState(workshop?.name ?? '')
  const [contact, setContact] = useState(workshop?.contactName ?? '')
  const [phone, setPhone] = useState(workshop?.phone ?? '')
  const [email, setEmail] = useState(workshop?.email ?? '')
  const [turnaround, setTurnaround] = useState(workshop?.turnaroundDays ? String(workshop.turnaroundDays) : '')
  const [net, setNet] = useState(workshop?.netDays ? String(workshop.netDays) : '')
  const [error, setError] = useState<string | null>(null)

  const days = (s: string) => (s.trim() === '' ? null : Number(s))

  function submit() {
    setError(null)
    start(async () => {
      const r = await saveWorkshopAction({
        id: workshop?.id ?? null,
        name,
        contactName: contact,
        phone,
        email,
        turnaroundDays: days(turnaround),
        netDays: days(net),
      })
      if (!r.ok) {
        setError(r.error === 'duplicate' ? x.duplicate : r.error === 'invalid' ? t.sendout.errors.invalid : t.sendout.errors.failed)
        return
      }
      router.refresh()
      onDone()
    })
  }

  const field = (label: string, value: string, set: (v: string) => void, props: Record<string, unknown> = {}, help?: string) => (
    <label className="block">
      <span className={`block ${LABEL}`}>{label}</span>
      <input value={value} onChange={(e) => set(e.target.value)} className={`${INPUT} mt-1`} {...props} />
      {help ? <span className="mt-1 block text-xs text-text-secondary">{help}</span> : null}
    </label>
  )

  return (
    <div className="mt-3 space-y-3 rounded-md border border-border bg-background p-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {field(x.name, name, setName, { maxLength: 120 })}
        {field(x.contact, contact, setContact, { maxLength: 120 })}
        {field(x.phone, phone, setPhone, { maxLength: 40, inputMode: 'tel' })}
        {field(x.email, email, setEmail, { maxLength: 200, type: 'email' })}
        {field(x.turnaround, turnaround, setTurnaround, { type: 'number', min: 1, max: 365 }, x.turnaroundHelp)}
        {field(x.netDays, net, setNet, { type: 'number', min: 1, max: 365 }, x.netDaysHelp)}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <button type="button" disabled={pending || !name.trim()} onClick={submit} className={PRIMARY_BTN}>
          {pending ? t.sendout.saving : t.sendout.save}
        </button>
        <button type="button" disabled={pending} onClick={onDone} className={OUTLINE_BTN}>
          {t.sendout.cancel}
        </button>
      </div>
    </div>
  )
}

function ModeCard({ mode, canManage }: { mode: WorkshopMode; canManage: boolean }) {
  const { t } = useI18n()
  const x = t.sendout.page
  const router = useRouter()
  const [value, setValue] = useState(mode)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  function pick(next: WorkshopMode) {
    setValue(next)
    setMsg(null)
    start(async () => {
      const r = await setWorkshopModeAction(next)
      if (!r.ok) {
        setValue(mode)
        setMsg({ ok: false, text: r.error === 'not_allowed' ? x.modeManagerOnly : t.sendout.errors.failed })
        return
      }
      setMsg({ ok: true, text: x.modeSaved })
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h2 className="font-semibold text-foreground">{x.modeTitle}</h2>
      <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.modeHelp}</p>
      <fieldset className="mt-3 space-y-2 text-sm" disabled={!canManage || pending}>
        {WORKSHOP_MODES.map((m) => (
          <label key={m} className="flex items-center gap-2">
            <input type="radio" name="workshop-mode" checked={value === m} onChange={() => pick(m)} />
            {x.modes[m]}
          </label>
        ))}
      </fieldset>
      {!canManage ? <p className="mt-2 text-sm text-text-secondary">{x.modeManagerOnly}</p> : null}
      {msg ? (
        <p role="status" className={`mt-2 text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
          {msg.text}
        </p>
      ) : null}
    </section>
  )
}
