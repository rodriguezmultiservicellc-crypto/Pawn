'use client'

import { useState, useTransition } from 'react'
import { Envelope, Hash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { nextEnvelopeNumberAction } from '@/lib/envelope/actions'
import { Modal, Footer } from '@/components/pos/Modal'

/**
 * Asked when a repair ticket or a layaway is about to be opened without an
 * envelope number (patches/0188; Eddy, 2026-12-02). The clerk types the number
 * on the envelope, or presses Generate for the shop's next four-digit number
 * and writes it on the envelope. Confirm hands the number back; the caller
 * then submits.
 *
 * Rendered as a plain overlay (no portal), so it may sit inside the ticket's
 * <form>: its buttons are type="button" and Enter is caught here, never
 * submitting that form.
 */
export function EnvelopeNumberAsk({
  kind,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  kind: 'repair' | 'layaway'
  /** The caller's own submit words ("Open ticket", "Open layaway…"). */
  confirmLabel: string
  onConfirm: (envelopeNumber: string) => void
  onCancel: () => void
}) {
  const { t } = useI18n()
  const te = t.envelope
  const [value, setValue] = useState('')
  const [generated, setGenerated] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const clean = value.replace(/\s+/g, ' ').trim()

  function generate() {
    setError(null)
    start(async () => {
      const r = await nextEnvelopeNumberAction()
      if (!r.ok) {
        setError(r.error === 'exhausted' ? te.exhausted : te.generateError)
        return
      }
      setValue(r.number)
      setGenerated(r.number)
    })
  }

  function confirm() {
    if (clean === '' || pending) return
    onConfirm(clean)
  }

  return (
    <Modal title={te.askTitle} onClose={onCancel}>
      <p className="text-sm text-foreground">{kind === 'repair' ? te.askRepair : te.askLayaway}</p>

      <label className="mt-4 block space-y-1">
        <span className="text-sm font-medium text-foreground">{te.label}</span>
        <input
          autoFocus
          maxLength={40}
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            if (generated && e.target.value !== generated) setGenerated(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              confirm()
            }
          }}
          className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 font-mono text-2xl font-bold tracking-wider text-foreground outline-none transition-colors focus:border-blue"
        />
      </label>

      <button
        type="button"
        onClick={generate}
        disabled={pending}
        className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50"
      >
        <Hash size={14} weight="bold" />
        {pending ? te.generating : te.generate}
      </button>

      {generated ? (
        <p role="status" className="mt-3 rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-sm font-semibold text-foreground">
          {te.writeIt.replace('{n}', generated)}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <Footer>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background"
        >
          {t.common.cancel}
        </button>
        <button
          type="button"
          onClick={confirm}
          disabled={clean === '' || pending}
          className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          <Envelope size={14} weight="bold" />
          {confirmLabel}
        </button>
      </Footer>
    </Modal>
  )
}
