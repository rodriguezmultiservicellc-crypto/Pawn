'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowSquareIn, Plus, Trash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FIREARM_TYPES, type FirearmType } from '@/lib/ffl/firearm'
import type { TransferRow } from '@/lib/ffl/server'
import { transferInAction } from '../../actions'
import { PartyFields, TransferList, inputCls } from '../shared'

type Gun = {
  manufacturer: string
  importer: string
  model: string
  serial_number: string
  firearm_type: FirearmType
  caliber: string
  cost: string
}
const blankGun = (): Gun => ({ manufacturer: '', importer: '', model: '', serial_number: '', firearm_type: 'handgun', caliber: '', cost: '' })

export default function TransferInContent({ rows }: { rows: TransferRow[] }) {
  const { t } = useI18n()
  const f = t.ffl
  const errs = f.errors as Record<string, string>
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [guns, setGuns] = useState<Gun[]>([blankGun()])
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const setGun = (i: number, k: keyof Gun, v: string) => setGuns((g) => g.map((x, j) => (j === i ? { ...x, [k]: v } : x)))

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <ArrowSquareIn size={28} className="text-gold" />
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{f.transferIn}</h1>
          <p className="text-sm text-muted">{f.transferInSubtitle}</p>
        </div>
      </div>

      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault()
          setMsg(null)
          const fd = new FormData(e.currentTarget)
          fd.set('guns', JSON.stringify(guns))
          start(async () => {
            const r = await transferInAction(fd)
            if (!r.ok) {
              setMsg({ ok: false, text: errs[r.error] ?? errs.generic })
              return
            }
            setMsg({ ok: true, text: f.transferSaved })
            formRef.current?.reset()
            setGuns([blankGun()])
            router.refresh()
          })
        }}
        className="space-y-5 rounded-xl border border-border bg-card p-5"
      >
        <PartyFields direction="in" />

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-foreground">{f.firearms}</legend>
          {guns.map((g, i) => (
            <div key={i} className="grid grid-cols-2 gap-2 rounded-xl border border-border p-3 sm:grid-cols-7">
              <input required value={g.manufacturer} onChange={(e) => setGun(i, 'manufacturer', e.target.value)} placeholder={f.fields.manufacturer} className={inputCls} />
              <input value={g.importer} onChange={(e) => setGun(i, 'importer', e.target.value)} placeholder={f.fields.importer} className={inputCls} />
              <input required value={g.model} onChange={(e) => setGun(i, 'model', e.target.value)} placeholder={f.fields.model} className={inputCls} />
              <input value={g.serial_number} onChange={(e) => setGun(i, 'serial_number', e.target.value)} placeholder={f.fields.serial_number} className={`${inputCls} font-mono`} />
              <select value={g.firearm_type} onChange={(e) => setGun(i, 'firearm_type', e.target.value)} className={inputCls}>
                {FIREARM_TYPES.map((x) => <option key={x} value={x}>{(f.types as Record<string, string>)[x]}</option>)}
              </select>
              <input value={g.caliber} onChange={(e) => setGun(i, 'caliber', e.target.value)} placeholder={f.fields.caliber} className={inputCls} />
              <div className="flex gap-2">
                <input type="number" step="0.01" min="0" value={g.cost} onChange={(e) => setGun(i, 'cost', e.target.value)} placeholder={f.cost} className={`${inputCls} font-mono`} />
                {guns.length > 1 ? (
                  <button type="button" onClick={() => setGuns((x) => x.filter((_, j) => j !== i))} aria-label={f.removeGun} className="text-muted hover:text-danger">
                    <Trash size={16} />
                  </button>
                ) : null}
              </div>
            </div>
          ))}
          <button type="button" onClick={() => setGuns((g) => [...g, blankGun()])} className="inline-flex items-center gap-1 text-sm font-semibold text-blue hover:text-blue-2">
            <Plus size={14} /> {f.addGun}
          </button>
        </fieldset>

        {msg ? <p className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
        <button type="submit" disabled={pending} className="rounded-xl bg-gold px-6 py-3 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50">
          {f.receive}
        </button>
      </form>

      <TransferList rows={rows} />
    </div>
  )
}
