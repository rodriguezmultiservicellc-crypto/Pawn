'use client'

import { useState, useTransition } from 'react'
import { CashRegister } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { Modal, Footer } from './Modal'
import { registerErrorText } from '@/lib/pos/register-errors'

/** Opens one register's drawer (patches/0189). */
export function OpenRegisterDialog({
  registerId,
  registerName,
  defaultOpeningCash,
  onClose,
  onSubmit,
}: {
  registerId: string
  registerName: string
  /** The float the last close left in this drawer. */
  defaultOpeningCash: number
  onClose: () => void
  onSubmit: (
    formData: FormData,
  ) => Promise<{ error?: string; ok?: boolean }>
}) {
  const { t } = useI18n()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [openingCash, setOpeningCash] = useState<string>(defaultOpeningCash.toFixed(2))
  const [notes, setNotes] = useState<string>('')

  function submit() {
    setError(null)
    const fd = new FormData()
    fd.set('register_id', registerId)
    fd.set('opening_cash', openingCash)
    if (notes) fd.set('notes', notes)
    startTransition(async () => {
      const res = await onSubmit(fd)
      if (res.error) setError(registerErrorText(res.error, t))
      else onClose()
    })
  }

  return (
    <Modal title={t.registers.openTitle.replace('{name}', registerName)} onClose={onClose}>
      {error ? (
        <div className="mb-3 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      <div className="space-y-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">
            {t.pos.register.openingCash}
          </span>
          <input
            type="number"
            step="0.01"
            min={0}
            value={openingCash}
            onChange={(e) => setOpeningCash(e.target.value)}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 font-mono text-sm text-foreground outline-none transition-colors focus:border-blue"
          />
          <span className="block text-xs text-muted">
            {t.pos.register.openingCashHelp}
          </span>
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">
            {t.pos.register.notes}
          </span>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          />
        </label>
      </div>

      <Footer>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-background hover:text-foreground"
        >
          {t.common.cancel}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={submit}
          className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-sm font-medium text-navy hover:bg-gold-2 disabled:opacity-50"
        >
          <CashRegister size={14} weight="bold" />
          {pending ? t.pos.register.opening : t.pos.register.open}
        </button>
      </Footer>
    </Modal>
  )
}
