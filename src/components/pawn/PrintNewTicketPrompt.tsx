'use client'

import { useState, useTransition, type ReactNode } from 'react'
import { CheckCircle, Printer } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { Modal } from '@/components/pos/Modal'
import PrintTagsMenu from '@/components/labels/PrintTagsMenu'
import { printTicketAction } from '@/app/(staff)/pawn/[id]/actions'
import type { TemplateChoice } from '@/lib/labels/templates'

/**
 * "Ticket saved — what do you want to print?" (Eddy, 2026-11-25 / 11-30).
 * Shown on /pawn?print=<loan id> after createLoanAction. One row per thing
 * to print, each with its own button (a browser opens one tab per click):
 *
 *   ticket    — locks the ticket (printTicketAction, rule 14) and opens its
 *               PDF; Enter prints it.
 *   envelope  — the 3×5 envelope label (tag kind 'pawn', PDF or Zebra,
 *               the shop's templates from Settings → Tags).
 *
 * To print something new after a pawn, add a row to `rows`.
 */
export function PrintNewTicketPrompt({
  loanId,
  ticketNumber,
  envelopeChoices,
  onClose,
}: {
  loanId: string
  ticketNumber: string
  /** Envelope label templates (templateChoices(…, 'pawn')). */
  envelopeChoices: TemplateChoice[]
  onClose: () => void
}) {
  const { t } = useI18n()
  const a = t.pawn.actions
  const [pending, startTransition] = useTransition()
  const [printed, setPrinted] = useState<Record<string, boolean>>({})
  const mark = (key: string) => setPrinted((p) => ({ ...p, [key]: true }))

  function printTicket() {
    startTransition(async () => {
      const res = await printTicketAction(loanId)
      if (!res.error) {
        window.open(`/api/print/loan/${loanId}`, '_blank', 'noopener,noreferrer')
        mark('ticket')
      }
    })
  }

  const rows: Array<{ key: string; label: string; action: ReactNode }> = [
    {
      key: 'ticket',
      label: a.printNowTicketRow,
      action: (
        <button
          type="button"
          autoFocus
          disabled={pending}
          onClick={printTicket}
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-gold px-5 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
        >
          <Printer size={16} weight="bold" />
          {a.printTicket}
        </button>
      ),
    },
    {
      key: 'envelope',
      label: a.printNowEnvelopeRow,
      action: (
        <PrintTagsMenu
          kind="pawn"
          target={{ loan: loanId }}
          choices={envelopeChoices}
          label={a.printEnvelope}
          onPrinted={() => mark('envelope')}
        />
      ),
    },
  ]
  const anyPrinted = Object.values(printed).some(Boolean)

  return (
    <Modal title={a.printNowTitle} onClose={onClose}>
      <p className="text-sm text-text-secondary">{a.printNowBody.replace('{number}', ticketNumber)}</p>
      <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <span className="min-w-0 flex-1 text-sm font-semibold text-foreground">{r.label}</span>
            {printed[r.key] ? (
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-success">
                <CheckCircle size={16} weight="bold" />
                {a.printNowPrinted}
              </span>
            ) : null}
            {r.action}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex items-center justify-end">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-11 items-center rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-background"
        >
          {anyPrinted ? a.printNowDone : a.printNowLater}
        </button>
      </div>
    </Modal>
  )
}
