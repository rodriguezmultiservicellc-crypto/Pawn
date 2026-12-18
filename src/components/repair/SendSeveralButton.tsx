'use client'

import { useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { Package, X } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { PRIMARY_BTN } from '@/lib/ui/ledger'
import type { BagCandidate, WorkshopView } from '@/lib/repair/sendout-server'
import { loadSendSeveralAction } from '@/app/(staff)/repair/sendout-actions'
import { BagForm } from './BagForm'

/**
 * "Send several" (patches/0333) as a popup: a button that opens a native
 * <dialog> and reads the workshops and the tickets that can go only then.
 * Used on the Repair list and on Workshops. Shown with 'repair.send_out'.
 */
export function SendSeveralButton({ className }: { className?: string }) {
  const { t } = useI18n()
  const dialog = useRef<HTMLDialogElement>(null)
  const [pending, start] = useTransition()
  const [data, setData] = useState<{ workshops: WorkshopView[]; candidates: BagCandidate[] } | null>(null)
  const [failed, setFailed] = useState(false)
  // A new form each time the popup opens (nothing left over from last time).
  const [round, setRound] = useState(0)

  function open() {
    setFailed(false)
    setData(null)
    setRound((r) => r + 1)
    dialog.current?.showModal()
    start(async () => {
      const r = await loadSendSeveralAction()
      if (r.ok) setData({ workshops: r.workshops, candidates: r.candidates })
      else setFailed(true)
    })
  }

  function close() {
    dialog.current?.close()
  }

  const hasWorkshop = data?.workshops.some((w) => w.isActive) ?? false

  return (
    <>
      <button type="button" onClick={open} className={className ?? PRIMARY_BTN}>
        <Package size={16} weight="bold" />
        <span>{t.sendout.bag.open}</span>
      </button>
      <dialog
        ref={dialog}
        onCancel={(e) => {
          if (e.target !== dialog.current) e.preventDefault()
        }}
        className="m-auto w-[calc(100%-2rem)] max-w-4xl rounded-xl border border-border bg-card p-0 shadow-lg backdrop:bg-navy/40"
      >
        <div className="relative max-h-[90vh] overflow-y-auto p-5">
          <button type="button" onClick={close} aria-label={t.sendout.cancel} className="absolute right-3 top-3 rounded-md p-1 text-text-secondary hover:bg-background">
            <X size={18} weight="bold" />
          </button>
          {pending || (!data && !failed) ? <p className="text-sm text-text-secondary">{t.sendout.bag.loading}</p> : null}
          {failed ? (
            <p role="alert" className="text-sm text-danger">
              {t.sendout.errors.failed}
            </p>
          ) : null}
          {data && !hasWorkshop ? (
            <p className="text-sm">
              {t.sendout.noWorkshops}{' '}
              <Link href="/repair/workshops" className="font-semibold text-blue hover:underline">
                {t.sendout.workshopsLink}
              </Link>
            </p>
          ) : null}
          {data && hasWorkshop ? <BagForm key={round} workshops={data.workshops} candidates={data.candidates} onClose={close} /> : null}
        </div>
      </dialog>
    </>
  )
}
