'use client'

// Restore a soft-deleted row from a Deleted list (patches/0159).

import { useActionState } from 'react'
import { ArrowCounterClockwise, CheckCircle } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { deleteErrorText } from '@/lib/deletes/messages'

type RestoreState = { ok?: boolean; error?: string }

export function RestoreButton({
  id,
  action,
}: {
  id: string
  action: (prev: RestoreState, formData: FormData) => Promise<RestoreState>
}) {
  const { t } = useI18n()
  const d = t.deletes
  const [state, formAction, pending] = useActionState(action, {})

  if (state.ok) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
        <CheckCircle size={14} weight="fill" />
        {d.restored}
      </span>
    )
  }

  return (
    <form action={formAction} className="inline-flex flex-col items-end gap-1">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground hover:bg-background disabled:opacity-50"
      >
        <ArrowCounterClockwise size={12} weight="bold" />
        {pending ? d.restoring : d.restore}
      </button>
      {state.error ? (
        <span className="max-w-xs text-right text-xs text-danger">{deleteErrorText(t, state.error)}</span>
      ) : null}
    </form>
  )
}
