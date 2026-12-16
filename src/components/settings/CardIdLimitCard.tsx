'use client'

import { useState, useTransition } from 'react'
import { IdentificationCard } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { saveCardIdLimitsAction } from '@/app/(staff)/settings/general/card-id-actions'

/** Settings > General: "ID for card payments" (patches/0284). Owner / chain_admin. */
export function CardIdLimitCard({ idAmount, detailsAmount }: { idAmount: number | null; detailsAmount: number | null }) {
  const { t } = useI18n()
  const s = t.cardId.settings
  const [id, setId] = useState(idAmount != null ? idAmount.toFixed(2) : '')
  const [details, setDetails] = useState(detailsAmount != null ? detailsAmount.toFixed(2) : '')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, start] = useTransition()

  function save() {
    setMsg(null)
    start(async () => {
      const r = await saveCardIdLimitsAction({ idAmount: id, detailsAmount: details })
      setMsg(r.ok ? { ok: true, text: s.saved } : { ok: false, text: s.errors[r.error] })
    })
  }

  const input = 'w-40 rounded-xl border-2 border-border bg-background px-3 py-2 font-mono text-sm outline-none focus:border-blue'
  return (
    <section id="card-id" className="scroll-mt-24 rounded-xl border border-border bg-card p-5">
      <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
        <IdentificationCard size={18} className="text-navy" /> {s.title}
      </h2>
      <p className="mt-1 max-w-2xl text-sm text-text-secondary">{s.help}</p>
      <div className="mt-4 flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 text-sm font-semibold text-foreground">
          {s.idLabel}
          <input value={id} onChange={(e) => setId(e.target.value)} inputMode="decimal" placeholder="200.00" className={input} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-semibold text-foreground">
          {s.detailsLabel}
          <input value={details} onChange={(e) => setDetails(e.target.value)} inputMode="decimal" placeholder="1000.00" className={input} />
        </label>
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          {s.save}
        </button>
      </div>
      <p className="mt-2 text-xs text-muted">{s.blankOff}</p>
      {msg ? <p className={`mt-2 text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
    </section>
  )
}
