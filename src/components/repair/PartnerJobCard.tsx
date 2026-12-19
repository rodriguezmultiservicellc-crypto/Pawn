'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Storefront } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import type { PartnerJobView } from '@/lib/repair/partners-server'
import { shipBackAction } from '@/app/(staff)/repair/partner-actions'
import { usePartnerError } from '@/components/repair/partner-error'

/**
 * On the WORKSHOP's ticket (patches/0334): this job came from a partner store.
 * That store approves the quote on its side; when the work is Ready the
 * workshop presses Ship back (no pickup, no payment here — the store is
 * charged when it receives the piece back).
 */
export function PartnerJobCard({ ticketId, status, job }: { ticketId: string; status: string; job: PartnerJobView }) {
  const { t } = useI18n()
  const x = t.repairPartners.job
  const partnerError = usePartnerError()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  function ship() {
    setError(null)
    start(async () => {
      const r = await shipBackAction(ticketId, note)
      if (!r.ok) return setError(partnerError(r.error))
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-info/30 bg-info/5 p-4">
      <h2 className="flex items-center gap-2 font-semibold text-foreground">
        <Storefront size={18} weight="bold" className="text-info" />
        {x.title.replace('{store}', job.store)}
      </h2>
      <p className="mt-1 text-sm text-text-secondary">
        {x.numbers.replace('{so}', job.sendoutNumber).replace('{ticket}', job.storeTicket ?? '—')}
      </p>
      <p className="mt-1 text-sm text-text-secondary">{status === 'picked_up' ? x.shippedHelp : status === 'awaiting_approval' ? x.waitingHelp : x.help}</p>
      {!job.sendoutOpen && status !== 'picked_up' ? <p className="mt-1 text-sm font-semibold text-warning">{x.closedByStore}</p> : null}

      {status === 'ready' && job.sendoutOpen && !open ? (
        <button type="button" onClick={() => setOpen(true)} className={`${PRIMARY_BTN} mt-3`}>
          {x.shipBtn.replace('{store}', job.store)}
        </button>
      ) : null}
      {open ? (
        <div className="mt-3 space-y-3 rounded-md border border-border bg-card p-3">
          <p className="text-sm text-text-secondary">{x.shipHelp}</p>
          <label className="block">
            <span className={`block ${LABEL}`}>{x.shipNote}</span>
            <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={ship} className={PRIMARY_BTN}>
              {pending ? t.sendout.saving : x.shipConfirm}
            </button>
            <button type="button" disabled={pending} onClick={() => setOpen(false)} className={OUTLINE_BTN}>
              {t.sendout.cancel}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
