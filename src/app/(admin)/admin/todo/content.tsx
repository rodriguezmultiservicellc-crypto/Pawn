'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle, Circle, PencilSimple, Plus, Robot, Trash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import {
  AREA_MAX,
  NOTES_MAX,
  TITLE_MAX,
  TODO_PRIORITIES,
  TODO_STATUSES,
  TODO_VIEWS,
  inView,
  sortTodos,
  type Todo,
  type TodoInput,
  type TodoPriority,
  type TodoStatus,
  type TodoView,
} from '@/lib/admin/todos'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { createTodoAction, removeTodoAction, setTodoStatusAction, updateTodoAction, type TodoResult } from './actions'

const EMPTY: TodoInput = { title: '', notes: '', area: '', priority: 'normal', status: 'open' }

const PRIORITY_CLASS: Record<TodoPriority, string> = {
  urgent: 'bg-danger/10 text-danger',
  high: 'bg-warning/15 text-foreground',
  normal: 'bg-border text-foreground',
  low: 'bg-background text-muted',
}

const STATUS_CLASS: Record<TodoStatus, string> = {
  in_progress: 'bg-info/10 text-info',
  planned: 'bg-navy/10 text-foreground',
  open: 'bg-border text-foreground',
  done: 'bg-success/10 text-success',
  dropped: 'bg-background text-muted',
}

/** Admin > To-do (patches/0311-0312). */
export default function TodoAdminContent({ todos }: { todos: Todo[] | null }) {
  const { t, lang } = useI18n()
  const a = t.adminTodo
  const router = useRouter()
  const [pending, start] = useTransition()
  // null = closed; '' = adding; an id = editing that one.
  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState<TodoInput>(EMPTY)
  const [view, setView] = useState<TodoView>('active')
  const [removing, setRemoving] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const run = (fn: () => Promise<TodoResult>, done?: () => void) => {
    setMsg(null)
    start(async () => {
      const r = await fn()
      if (!r.ok) {
        setMsg({ ok: false, text: a.errors[r.error] })
        return
      }
      done?.()
      router.refresh()
    })
  }

  const openForm = (x: Todo | null) => {
    setMsg(null)
    setEditing(x ? x.id : '')
    setForm(x ? { title: x.title, notes: x.notes ?? '', area: x.area ?? '', priority: x.priority, status: x.status } : EMPTY)
  }

  const save = () =>
    run(
      () => (editing ? updateTodoAction(editing, form) : createTodoAction(form)),
      () => setEditing(null),
    )

  const day = (iso: string) => new Date(iso).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' })

  if (todos === null) {
    return <p className="rounded-xl border border-border bg-card p-10 text-center text-sm text-danger">{a.loadFailed}</p>
  }
  const shown = sortTodos(todos.filter((x) => inView(x, view)))
  const count = (v: TodoView) => todos.filter((x) => inView(x, v)).length

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h1 className="font-display text-2xl font-bold text-foreground">{a.title}</h1>
          <p className="mt-1 text-sm text-muted">{a.subtitle}</p>
        </div>
        {editing === null ? (
          <button type="button" onClick={() => openForm(null)} className={`${PRIMARY_BTN} h-11`}>
            <Plus size={14} weight="bold" />
            {a.add}
          </button>
        ) : null}
      </header>

      {msg ? (
        <p role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
          {msg.text}
        </p>
      ) : null}

      {editing !== null ? (
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <h2 className="font-semibold text-foreground">{editing ? a.editTitle : a.addTitle}</h2>
          <label className="block">
            <span className={`mb-1 block ${LABEL}`}>{a.fields.title}</span>
            <input
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              maxLength={TITLE_MAX}
              placeholder={a.titlePlaceholder}
              className={INPUT}
              autoFocus
            />
          </label>
          <label className="block">
            <span className={`mb-1 block ${LABEL}`}>{a.fields.notes}</span>
            <textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              maxLength={NOTES_MAX}
              rows={5}
              placeholder={a.notesPlaceholder}
              className={`${INPUT} h-auto py-2`}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className={`mb-1 block ${LABEL}`}>{a.fields.area}</span>
              <input
                value={form.area}
                onChange={(e) => setForm({ ...form, area: e.target.value })}
                maxLength={AREA_MAX}
                placeholder={a.areaPlaceholder}
                className={INPUT}
              />
            </label>
            <label className="block">
              <span className={`mb-1 block ${LABEL}`}>{a.fields.priority}</span>
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={INPUT}>
                {TODO_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {a.priorities[p]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className={`mb-1 block ${LABEL}`}>{a.fields.status}</span>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={INPUT}>
                {TODO_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {a.statuses[s]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={save} disabled={pending || !form.title.trim()} className={`${PRIMARY_BTN} h-11`}>
              {pending ? a.saving : a.save}
            </button>
            <button type="button" onClick={() => setEditing(null)} disabled={pending} className={OUTLINE_BTN}>
              {a.cancel}
            </button>
          </div>
        </section>
      ) : null}

      <div role="tablist" className="flex flex-wrap gap-2">
        {TODO_VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={`rounded-full px-3 py-1.5 text-sm font-semibold ${FOCUS} ${
              view === v ? 'bg-navy text-white' : 'border border-border bg-card text-foreground hover:bg-background'
            }`}
          >
            {a.views[v]} <span className="font-mono text-xs opacity-75">{count(v)}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-xl border border-border bg-card p-10 text-center text-sm text-muted">{view === 'active' ? a.noneActive : a.none}</p>
      ) : (
        <ul className="space-y-2">
          {shown.map((x) => {
            const done = x.status === 'done'
            return (
              <li key={x.id} className="flex gap-3 rounded-xl border border-border bg-card p-4">
                <button
                  type="button"
                  onClick={() => run(() => setTodoStatusAction(x.id, done ? 'open' : 'done'))}
                  disabled={pending}
                  title={done ? a.markOpen : a.markDone}
                  aria-label={done ? a.markOpen : a.markDone}
                  className={`mt-0.5 shrink-0 rounded-full ${FOCUS} ${done ? 'text-success' : 'text-muted hover:text-foreground'}`}
                >
                  {done ? <CheckCircle size={22} weight="fill" /> : <Circle size={22} />}
                </button>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className={`font-semibold ${done || x.status === 'dropped' ? 'text-muted line-through' : 'text-foreground'}`}>{x.title}</p>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className={`rounded-full px-2 py-0.5 font-semibold ${PRIORITY_CLASS[x.priority]}`}>{a.priorities[x.priority]}</span>
                    <select
                      value={x.status}
                      onChange={(e) => run(() => setTodoStatusAction(x.id, e.target.value as TodoStatus))}
                      disabled={pending}
                      aria-label={a.fields.status}
                      className={`rounded-full border-0 px-2 py-0.5 text-xs font-semibold ${STATUS_CLASS[x.status]} ${FOCUS}`}
                    >
                      {TODO_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {a.statuses[s]}
                        </option>
                      ))}
                    </select>
                    {x.area ? <span className="rounded-full border border-border px-2 py-0.5 text-foreground">{x.area}</span> : null}
                    {x.added_by_kind === 'claude' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-gold/15 px-2 py-0.5 font-semibold text-foreground">
                        <Robot size={12} />
                        {a.byClaude}
                      </span>
                    ) : null}
                    <span className="text-muted">
                      {a.added} {day(x.created_at)}
                      {x.done_at ? ` · ${a.doneOn} ${day(x.done_at)}` : ''}
                    </span>
                  </div>
                  {x.notes ? <p className="whitespace-pre-wrap text-sm text-foreground/80">{x.notes}</p> : null}
                </div>
                <div className="flex shrink-0 items-start gap-1">
                  <button
                    type="button"
                    onClick={() => openForm(x)}
                    disabled={pending}
                    title={a.edit}
                    aria-label={a.edit}
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-background hover:text-foreground ${FOCUS}`}
                  >
                    <PencilSimple size={16} />
                  </button>
                  {removing === x.id ? (
                    <button
                      type="button"
                      onClick={() => run(() => removeTodoAction(x.id), () => setRemoving(null))}
                      disabled={pending}
                      className="h-9 rounded-md bg-danger px-2 text-xs font-semibold text-white"
                    >
                      {a.confirmRemove}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRemoving(x.id)}
                      disabled={pending}
                      title={a.remove}
                      aria-label={a.remove}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-md text-danger hover:bg-danger/10 ${FOCUS}`}
                    >
                      <Trash size={16} />
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
