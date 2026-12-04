'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { DownloadSimple, NotePencil, ShieldCheck, Warning, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FFL_CORRECTABLE, FIREARM_TYPES, type FflCorrectable } from '@/lib/ffl/firearm'
import type { BookCorrection, BookLine } from '@/lib/ffl/server'
import { correctLineAction, lineCorrectionsAction, saveLicenseAction } from './actions'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

const inputCls =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'

export default function GunLogContent({
  lines,
  open,
  q,
  canCorrect,
  isOwner,
  license,
}: {
  lines: BookLine[]
  open: boolean
  q: string
  canCorrect: boolean
  isOwner: boolean
  license: { number: string | null; type: string | null; expiresOn: string | null }
}) {
  const { t } = useI18n()
  const f = t.ffl
  const router = useRouter()
  const [editing, setEditing] = useState<BookLine | null>(null)
  const exportQs = new URLSearchParams({ view: open ? 'open' : 'all', ...(q ? { q } : {}) }).toString()

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <ShieldCheck size={28} className="text-gold" />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl font-bold text-foreground">{f.gunLog}</h1>
          <p className="text-sm text-muted">{f.gunLogSubtitle}</p>
        </div>
        <a href={`/api/ffl/book/csv?${exportQs}`} className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground hover:border-gold">
          <DownloadSimple size={16} /> CSV
        </a>
        <a href={`/api/ffl/book/pdf?${exportQs}`} className="inline-flex items-center gap-1 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground hover:border-gold">
          <DownloadSimple size={16} /> PDF
        </a>
      </div>

      <LicenseCard license={license} isOwner={isOwner} />

      <form className="flex flex-wrap items-end gap-3" action="/ffl">
        <label className="block min-w-[16rem] flex-1 space-y-1 text-sm">
          <span className="font-semibold text-foreground">{f.search}</span>
          <input name="q" defaultValue={q} placeholder={f.searchPlaceholder} className={inputCls} />
        </label>
        <select name="view" defaultValue={open ? 'open' : 'all'} className={`${inputCls} w-auto`}>
          <option value="open">{f.viewOpen}</option>
          <option value="all">{f.viewAll}</option>
        </select>
        <button type="submit" className="rounded-xl bg-navy px-4 py-2 text-sm font-semibold text-white hover:brightness-110">
          {f.apply}
        </button>
      </form>

      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        {lines.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted">{f.empty}</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted">
                <th className="px-3 py-2 font-semibold">#</th>
                <th className="px-3 py-2 font-semibold">{f.col.firearm}</th>
                <th className="px-3 py-2 font-semibold">{f.col.acquired}</th>
                <th className="px-3 py-2 font-semibold">{f.col.disposed}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {lines.map((l) => (
                <tr key={l.id} className={`align-top ${l.voidedAt ? 'opacity-60' : ''}`}>
                  <td className="px-3 py-2 font-mono">{l.line}</td>
                  <td className="px-3 py-2">
                    <span className="block font-semibold text-foreground">
                      {[l.manufacturer, l.model].filter(Boolean).join(' ') || '—'}
                    </span>
                    <span className="block text-xs text-muted">
                      {[l.type ? (f.types as Record<string, string>)[l.type] : null, l.caliber, l.importer ? `${f.importer}: ${l.importer}` : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    <span className="block font-mono text-xs text-foreground">{f.serial}: {l.serial ?? f.noSerial}</span>
                    {l.inventoryItemId ? (
                      <Link href={`/inventory/${l.inventoryItemId}`} className="text-xs text-blue hover:text-blue-2">{f.inStock}</Link>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    <span className="block font-mono text-xs">{l.acquiredOn}</span>
                    <span className="block text-xs text-muted">{(f.acqKinds as Record<string, string>)[l.acqKind] ?? l.acqKind}</span>
                    <span className="block">{l.acqName}</span>
                    <span className="block text-xs text-muted">{l.acqFfl ? `FFL ${l.acqFfl}` : l.acqAddress}</span>
                    {l.acqLoanId ? (
                      <Link href={`/pawn/${l.acqLoanId}`} className="text-xs text-blue hover:text-blue-2">{f.openTicket}</Link>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    {l.voidedAt ? (
                      <span className="inline-flex items-center gap-1 text-xs text-danger"><Warning size={14} /> {f.voided}: {l.voidReason}</span>
                    ) : l.disposedOn ? (
                      <>
                        <span className="block font-mono text-xs">{l.disposedOn}</span>
                        <span className="block text-xs text-muted">{(f.dispKinds as Record<string, string>)[l.dispKind ?? ''] ?? l.dispKind}</span>
                        <span className="block">{l.dispName}</span>
                        <span className="block text-xs text-muted">
                          {l.dispFfl ? `FFL ${l.dispFfl}` : [l.dispAddress, l.form4473 ? `4473 ${l.form4473}` : null, l.nics ? `NICS ${l.nics}` : null].filter(Boolean).join(' · ')}
                        </span>
                      </>
                    ) : (
                      <span className="text-xs text-success">{f.onHand}</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {l.corrections > 0 ? <span className="mr-2 text-xs text-muted">{f.corrected.replace('{n}', String(l.corrections))}</span> : null}
                    {canCorrect || l.corrections > 0 ? (
                      <button type="button" onClick={() => setEditing(l)} className="inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-blue">
                        <NotePencil size={14} /> {canCorrect ? f.correct : f.history}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {editing ? (
        <CorrectionDialog
          line={editing}
          canCorrect={canCorrect}
          onClose={(changed) => {
            setEditing(null)
            if (changed) router.refresh()
          }}
        />
      ) : null}
    </div>
  )
}

function LicenseCard({ license, isOwner }: { license: { number: string | null; type: string | null; expiresOn: string | null }; isOwner: boolean }) {
  const { t } = useI18n()
  const f = t.ffl
  const errs = f.errors as Record<string, string>
  const [v, setV] = useState({ number: license.number ?? '', type: license.type ?? '02', expiresOn: license.expiresOn ?? '' })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  if (!isOwner && !license.number) {
    return <p className="rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-warning">{f.noLicense}</p>
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        setMsg(null)
        start(async () => {
          const r = await saveLicenseAction(v)
          setMsg(r.ok ? { ok: true, text: f.saved } : { ok: false, text: errs[r.error] ?? errs.generic })
        })
      }}
      className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-4"
    >
      <label className="block space-y-1 text-sm sm:col-span-2">
        <span className="font-semibold text-foreground">{f.licenseNumber}</span>
        <input disabled={!isOwner} value={v.number} onChange={(e) => setV({ ...v, number: e.target.value })} placeholder="1-59-XXX-XX-XX-XXXXX" className={`${inputCls} font-mono`} />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-semibold text-foreground">{f.licenseType}</span>
        <select disabled={!isOwner} value={v.type} onChange={(e) => setV({ ...v, type: e.target.value })} className={inputCls}>
          {['01', '02', '03', '06', '07', '08', '09', '10', '11'].map((x) => (
            <option key={x} value={x}>{x}{x === '02' ? ` — ${f.pawnbroker}` : ''}</option>
          ))}
        </select>
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-semibold text-foreground">{f.licenseExpires}</span>
        <input type="date" disabled={!isOwner} value={v.expiresOn} onChange={(e) => setV({ ...v, expiresOn: e.target.value })} className={inputCls} />
      </label>
      {isOwner ? (
        <div className="flex items-center gap-3 sm:col-span-4">
          <button type="submit" disabled={pending} className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50">{f.saveLicense}</button>
          {msg ? <span className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</span> : null}
        </div>
      ) : null}
    </form>
  )
}

const LINE_VALUE: Record<FflCorrectable, (l: BookLine) => string | null> = {
  manufacturer: (l) => l.manufacturer,
  importer: (l) => l.importer,
  model: (l) => l.model,
  serial_number: (l) => l.serial,
  firearm_type: (l) => l.type,
  caliber: (l) => l.caliber,
  acq_name: (l) => l.acqName,
  acq_address: (l) => l.acqAddress,
  acq_ffl_number: (l) => l.acqFfl,
  disp_name: (l) => l.dispName,
  disp_address: (l) => l.dispAddress,
  disp_ffl_number: (l) => l.dispFfl,
  form_4473_number: (l) => l.form4473,
  nics_transaction_number: (l) => l.nics,
}

function CorrectionDialog({ line, canCorrect, onClose }: { line: BookLine; canCorrect: boolean; onClose: (changed: boolean) => void }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const f = t.ffl
  const fields = f.fields as Record<string, string>
  const errs = f.errors as Record<string, string>
  const [field, setField] = useState<FflCorrectable>('serial_number')
  const [value, setValue] = useState(LINE_VALUE.serial_number(line) ?? '')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [history, setHistory] = useState<BookCorrection[] | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    let live = true
    lineCorrectionsAction(line.id).then((h) => {
      if (live) setHistory(h)
    })
    return () => {
      live = false
    }
  }, [line.id])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg space-y-4 rounded-xl border border-border bg-card p-5 shadow-lg">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-foreground">{f.lineTitle.replace('{n}', String(line.line))}</h2>
          <button type="button" onClick={() => onClose(false)} aria-label={f.close} className="text-muted hover:text-foreground"><X size={18} /></button>
        </div>

        {canCorrect && !line.voidedAt ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              setError(null)
              start(async () => {
                const r = await correctLineAction({ bookId: line.id, field, value, reason })
                if (r.ok) onClose(true)
                else setError(errs[r.error] ?? errs.generic)
              })
            }}
          >
            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-foreground">{f.field}</span>
              <select
                value={field}
                onChange={(e) => {
                  const k = e.target.value as FflCorrectable
                  setField(k)
                  setValue(LINE_VALUE[k](line) ?? '')
                }}
                className={inputCls}
              >
                {FFL_CORRECTABLE.map((k) => <option key={k} value={k}>{fields[k]}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-foreground">{f.newValue}</span>
              {field === 'firearm_type' ? (
                <select value={value} onChange={(e) => setValue(e.target.value)} className={inputCls}>
                  {FIREARM_TYPES.map((x) => <option key={x} value={x}>{(f.types as Record<string, string>)[x]}</option>)}
                </select>
              ) : (
                <input value={value} onChange={(e) => setValue(e.target.value)} className={inputCls} />
              )}
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-semibold text-foreground">{f.reason}</span>
              <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} className={inputCls} />
            </label>
            {error ? <p className="text-sm text-danger">{error}</p> : null}
            <button type="submit" disabled={pending} className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50">{f.saveCorrection}</button>
          </form>
        ) : null}

        <div>
          <h3 className="text-sm font-semibold text-foreground">{f.historyTitle}</h3>
          {!history || history.length === 0 ? (
            <p className="text-sm text-muted">{f.noCorrections}</p>
          ) : (
            <ul className="mt-2 space-y-2 text-xs">
              {history.map((c, i) => (
                <li key={i} className="rounded-xl border border-border px-3 py-2">
                  <span className="font-semibold text-foreground">{fields[c.field] ?? c.field}</span>: {c.oldValue ?? '—'} → {c.newValue ?? '—'}
                  <span className="block text-muted">{c.reason} · {shortDateTime(c.at, timeZone)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
