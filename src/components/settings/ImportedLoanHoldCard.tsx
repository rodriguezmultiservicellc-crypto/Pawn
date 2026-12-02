'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { PauseCircle } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { setImportedLoanHoldAction } from '@/app/(staff)/settings/communications/actions'

/**
 * Settings > Communications: hold automatic messages about imported pawn
 * tickets until cutover (settings.hold_imported_loan_messages, patches/0182).
 * Shown when the shop has imported tickets; owner / chain_admin may switch.
 */
export function ImportedLoanHoldCard({
  held,
  importedCount,
  canChange,
}: {
  held: boolean
  importedCount: number
  canChange: boolean
}) {
  const { t } = useI18n()
  const tm = t.messages
  const router = useRouter()
  const [failed, setFailed] = useState(false)
  const [pending, start] = useTransition()

  const toggle = () => {
    if (held && !window.confirm(tm.importHoldConfirmOff)) return
    setFailed(false)
    start(async () => {
      const r = await setImportedLoanHoldAction(!held)
      if (!r.ok) {
        setFailed(true)
        return
      }
      router.refresh()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
            <PauseCircle size={18} className="text-navy" /> {tm.importHoldTitle}
          </h2>
          <p className="mt-1 text-sm text-text-secondary">{tm.importHoldBody}</p>
          <p className="mt-1 text-xs text-muted">{tm.importHoldCount.replace('{n}', importedCount.toLocaleString())}</p>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`rounded-md px-2 py-1 text-xs font-semibold ${
              held ? 'bg-warning/10 text-warning' : 'bg-success/10 text-success'
            }`}
          >
            {held ? tm.importHoldOn : tm.importHoldOff}
          </span>
          {canChange ? (
            <button
              type="button"
              onClick={toggle}
              disabled={pending}
              className="rounded-xl bg-gold px-3 py-1.5 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              {held ? tm.importHoldTurnOff : tm.importHoldTurnOn}
            </button>
          ) : null}
        </div>
      </div>
      {failed ? <p className="mt-2 text-xs text-danger">{tm.importHoldError}</p> : null}
    </section>
  )
}
