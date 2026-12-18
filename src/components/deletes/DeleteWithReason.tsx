'use client'

// Delete with a reason (patches/0159) — stock and customers. A native
// <dialog>: reason (required), note (required for "Other"), confirm. The
// server action answers an error code; `errorText` turns it into words.

import { useActionState, useRef } from 'react'
import { Trash, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useVoidReasonOptional } from '@/lib/voids/context'

type DeleteState = { error?: string }

export function DeleteWithReason({
  id,
  action,
  reasons,
  title,
  intro,
  errorText,
}: {
  id: string
  action: (prev: DeleteState, formData: FormData) => Promise<DeleteState>
  reasons: ReadonlyArray<{ value: string; label: string }>
  title: string
  intro: string
  errorText: (code: string) => string
}) {
  const { t } = useI18n()
  const d = t.deletes
  // Settings > General / 'settings.void_without_reason' (patches/0208).
  const reasonOptional = useVoidReasonOptional()
  const dialog = useRef<HTMLDialogElement>(null)
  const [state, formAction, pending] = useActionState(action, {})

  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="inline-flex items-center gap-1 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm font-medium text-danger hover:bg-danger/10"
      >
        <Trash size={14} weight="bold" />
        {t.common.delete}
      </button>
      <dialog
        ref={dialog}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-border bg-card p-0 shadow-lg backdrop:bg-navy/40"
      >
        <form action={formAction} className="space-y-3 p-5">
          <input type="hidden" name="id" value={id} />
          <h3 className="text-base font-semibold text-foreground">{title}</h3>
          <p className="text-sm text-muted">{intro}</p>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">{d.reason}{reasonOptional ? ` ${t.common.reasonOptional}` : ' *'}</span>
            <select
              name="reason"
              required={!reasonOptional}
              defaultValue=""
              className="block w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none"
            >
              <option value="" disabled={!reasonOptional}>
                {d.pickReason}
              </option>
              {reasons.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium text-foreground">{d.note}</span>
            <textarea
              name="note"
              rows={2}
              maxLength={500}
              placeholder={d.notePlaceholder}
              className="block w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none"
            />
          </label>

          {state.error ? (
            <p className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
              <Warning size={14} weight="bold" className="mt-0.5 flex-shrink-0" />
              {errorText(state.error)}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="rounded-md border border-border px-3 py-2 text-sm text-foreground hover:bg-background"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex items-center gap-1 rounded-md bg-danger px-3 py-2 text-sm font-semibold text-white hover:bg-danger/90 disabled:opacity-50"
            >
              <Trash size={14} weight="bold" />
              {pending ? t.common.saving : d.confirm}
            </button>
          </div>
        </form>
      </dialog>
    </>
  )
}
