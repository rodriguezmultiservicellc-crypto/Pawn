'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { NotePencil, Trash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { shopDateTime } from '@/lib/format/datetime'
import { addRecordNoteAction, removeRecordNoteAction, type RecordNoteError } from '@/app/(staff)/record-notes-actions'
import type { RecordKind, RecordNote } from '@/lib/notes/server'
import { TIMELINE_CHANGED } from '@/lib/clienteling/timeline'

/**
 * The Notes section of a layaway, pawn ticket or sale (patches/0206): staff
 * notes, newest first, each with who wrote it and when. Write needs
 * 'customers.record_notes'; remove = your own, or anyone's with
 * 'customers.record_notes_remove' (the actions check both again).
 */
export function RecordNotesPanel({
  kind,
  recordId,
  notes,
  userId,
  canWrite,
  canRemoveAny,
}: {
  kind: RecordKind
  recordId: string
  notes: RecordNote[]
  userId: string
  canWrite: boolean
  canRemoveAny: boolean
}) {
  const { t } = useI18n()
  const tn = t.recordNotes
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [body, setBody] = useState('')
  const [error, setError] = useState<RecordNoteError | null>(null)
  const [pending, start] = useTransition()
  /**
   * A customer's notes are also lines of the Sales CRM timeline on the same
   * tab, which reloads only on this event (router.refresh does not reach its
   * state). The other kinds — layaway, loan, sale, repair — have no timeline.
   */
  const changed = () => {
    if (kind === 'customer') window.dispatchEvent(new Event(TIMELINE_CHANGED))
  }

  function add() {
    setError(null)
    start(async () => {
      const r = await addRecordNoteAction({ kind, recordId, body })
      if (!r.ok) {
        setError(r.error)
        return
      }
      setBody('')
      router.refresh()
      changed()
    })
  }

  function remove(id: string) {
    if (!window.confirm(tn.removeConfirm)) return
    setError(null)
    start(async () => {
      const r = await removeRecordNoteAction({ noteId: id })
      if (!r.ok) {
        setError(r.error)
        return
      }
      router.refresh()
      changed()
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card">
      <header className="flex flex-wrap items-baseline gap-x-3 border-b border-border px-5 py-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-foreground">
          <NotePencil size={16} weight="bold" />
          {notes.length ? tn.count.replace('{n}', String(notes.length)) : tn.title}
        </h2>
        <span className="text-xs text-text-secondary">{tn.internal}</span>
      </header>

      {canWrite ? (
        <div className="space-y-2 border-b border-border px-5 py-3">
          <label htmlFor={`note-${recordId}`} className="sr-only">
            {tn.title}
          </label>
          <textarea
            id={`note-${recordId}`}
            rows={2}
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              // Ctrl/Cmd + Enter saves; Enter alone is a new line.
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && body.trim()) {
                e.preventDefault()
                add()
              }
            }}
            placeholder={tn.placeholder}
            className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
          />
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={pending || !body.trim()}
              onClick={add}
              className="inline-flex min-h-10 items-center rounded-xl bg-gold px-4 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              {pending ? tn.adding : tn.add}
            </button>
            {error ? <span role="alert" className="text-sm text-danger">{tn.errors[error]}</span> : null}
          </div>
        </div>
      ) : error ? (
        <p role="alert" className="px-5 py-2 text-sm text-danger">{tn.errors[error]}</p>
      ) : null}

      {notes.length === 0 ? (
        <p className="px-5 py-4 text-sm text-muted">{tn.empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {notes.map((n) => (
            <li key={n.id} className="px-5 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-text-secondary">
                <span className="font-semibold text-foreground">{n.author ?? tn.unknownAuthor}</span>
                <span>{shopDateTime(n.created_at, timeZone)}</span>
                {canWrite && (n.created_by === userId || canRemoveAny) ? (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => remove(n.id)}
                    className="ml-auto inline-flex items-center gap-1 text-danger hover:underline disabled:opacity-50"
                  >
                    <Trash size={12} weight="bold" />
                    {tn.remove}
                  </button>
                ) : null}
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words text-foreground">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
