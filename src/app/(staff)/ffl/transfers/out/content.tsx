'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowSquareOut } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import type { StockFirearm, TransferRow } from '@/lib/ffl/server'
import { transferOutAction } from '../../actions'
import { PartyFields, TransferList } from '../shared'

export default function TransferOutContent({ rows, stock }: { rows: TransferRow[]; stock: StockFirearm[] }) {
  const { t } = useI18n()
  const f = t.ffl
  const errs = f.errors as Record<string, string>
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <ArrowSquareOut size={28} className="text-gold" />
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{f.transferOut}</h1>
          <p className="text-sm text-muted">{f.transferOutSubtitle}</p>
        </div>
      </div>

      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault()
          setMsg(null)
          const fd = new FormData(e.currentTarget)
          start(async () => {
            const r = await transferOutAction(fd)
            if (!r.ok) {
              setMsg({ ok: false, text: errs[r.error] ?? errs.generic })
              return
            }
            setMsg({ ok: true, text: f.transferSaved })
            formRef.current?.reset()
            router.refresh()
          })
        }}
        className="space-y-5 rounded-xl border border-border bg-card p-5"
      >
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-foreground">{f.firearmsToShip}</legend>
          {stock.length === 0 ? (
            <p className="text-sm text-muted">{f.noStock}</p>
          ) : (
            <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border">
              {stock.map((s) => (
                <li key={s.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                    <input type="checkbox" name="item_id" value={s.id} />
                    <span className="font-mono text-xs text-muted">{s.sku}</span>
                    <span className="min-w-0 flex-1 truncate text-foreground">{s.description}</span>
                    <span className="font-mono text-xs text-foreground">{s.serial ?? f.noSerial}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <PartyFields direction="out" />

        {msg ? <p className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
        <button type="submit" disabled={pending || stock.length === 0} className="rounded-xl bg-gold px-6 py-3 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50">
          {f.ship}
        </button>
      </form>

      <TransferList rows={rows} />
    </div>
  )
}
