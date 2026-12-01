'use client'

import { useState } from 'react'
import { FileText } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { TransferRow } from '@/lib/ffl/server'
import { licenseCopyUrlAction } from '../actions'

export const inputCls =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'

/** The other licensee on a transfer: FFL number, name, address, license copy, shipping. */
export function PartyFields({ direction }: { direction: 'in' | 'out' }) {
  const { t } = useI18n()
  const f = t.ffl
  const field = (name: string, label: string, opts: { required?: boolean; type?: string; mono?: boolean; span?: boolean } = {}) => (
    <label className={`block space-y-1 text-sm ${opts.span ? 'sm:col-span-2' : ''}`}>
      <span className="font-semibold text-foreground">{label}</span>
      <input name={name} type={opts.type ?? 'text'} required={opts.required} className={`${inputCls} ${opts.mono ? 'font-mono' : ''}`} />
    </label>
  )
  return (
    <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <legend className="mb-2 text-sm font-semibold text-foreground">{direction === 'in' ? f.fromLicensee : f.toLicensee}</legend>
      {field('ffl', f.otherFfl, { required: true, mono: true })}
      {field('date', f.date, { type: 'date' })}
      {field('name', f.otherName, { required: true, span: true })}
      {field('address', f.otherAddress, { required: true, span: true })}
      <label className="block space-y-1 text-sm sm:col-span-2">
        <span className="font-semibold text-foreground">{f.licenseCopy}</span>
        <input name="license" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="block text-sm" />
        <span className="block text-xs text-muted">{f.licenseCopyHelp}</span>
      </label>
      {field('carrier', f.carrier)}
      {field('tracking', f.tracking, { mono: true })}
      <label className="block space-y-1 text-sm sm:col-span-2">
        <span className="font-semibold text-foreground">{f.notes}</span>
        <textarea name="notes" rows={2} className={inputCls} />
      </label>
    </fieldset>
  )
}

export function TransferList({ rows }: { rows: TransferRow[] }) {
  const { t } = useI18n()
  const f = t.ffl
  const [opening, setOpening] = useState<string | null>(null)
  const openCopy = async (id: string) => {
    setOpening(id)
    const url = await licenseCopyUrlAction(id)
    setOpening(null)
    if (url) window.open(url, '_blank', 'noopener')
  }
  return (
    <section className="rounded-xl border border-border bg-card">
      <h2 className="border-b border-border px-5 py-3 text-sm font-semibold text-foreground">{f.pastTransfers}</h2>
      {rows.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted">{f.noTransfers}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start gap-3 px-5 py-3 text-sm">
              <span className="font-mono font-semibold">{r.number}</span>
              <span className="font-mono text-xs text-muted">{r.date}</span>
              <div className="min-w-0 flex-1">
                <p className="text-foreground">{r.name} · <span className="font-mono text-xs">FFL {r.ffl}</span></p>
                <p className="text-xs text-muted">{r.address}</p>
                <p className="text-xs text-foreground">
                  {r.guns.map((g) => [g.manufacturer, g.model, g.serial ? `#${g.serial}` : null].filter(Boolean).join(' ')).join(' · ')}
                </p>
                {r.carrier || r.tracking ? <p className="text-xs text-muted">{[r.carrier, r.tracking].filter(Boolean).join(' ')}</p> : null}
              </div>
              {r.hasLicenseCopy ? (
                <button type="button" onClick={() => openCopy(r.id)} disabled={opening === r.id} className="inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-blue disabled:opacity-50">
                  <FileText size={14} /> {f.licenseCopy}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
