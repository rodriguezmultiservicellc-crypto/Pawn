/**
 * Admin > To-do (patches/0311-0312; Eddy, 2026-12-17): Sol's own list of
 * things to build, written by Eddy on the page AND by the Claude session
 * (scripts/todos.mjs), read at every session resume. Pure — the browser may
 * import it. The lists are ALSO CHECKs in 0311 / 0312 — change both.
 */

export const TODO_PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const
export type TodoPriority = (typeof TODO_PRIORITIES)[number]

export const TODO_STATUSES = ['in_progress', 'planned', 'open', 'done', 'dropped'] as const
export type TodoStatus = (typeof TODO_STATUSES)[number]

export const TODO_ADDED_BY = ['admin', 'claude'] as const
export type TodoAddedBy = (typeof TODO_ADDED_BY)[number]

export const TITLE_MAX = 200
export const NOTES_MAX = 5000
export const AREA_MAX = 60

export type Todo = {
  id: string
  title: string
  notes: string | null
  area: string | null
  priority: TodoPriority
  status: TodoStatus
  added_by_kind: TodoAddedBy
  done_at: string | null
  created_at: string
  updated_at: string
}

export type TodoInput = { title: string; notes: string; area: string; priority: string; status: string }

export type TodoError = 'title_required' | 'title_too_long' | 'notes_too_long' | 'area_too_long' | 'bad_priority' | 'bad_status'

export type CleanTodo = { title: string; notes: string | null; area: string | null; priority: TodoPriority; status: TodoStatus }

export function cleanTodo(input: TodoInput): { ok: true; value: CleanTodo } | { ok: false; error: TodoError } {
  const title = String(input.title ?? '').trim()
  if (title === '') return { ok: false, error: 'title_required' }
  if (title.length > TITLE_MAX) return { ok: false, error: 'title_too_long' }
  const notes = String(input.notes ?? '').trim()
  if (notes.length > NOTES_MAX) return { ok: false, error: 'notes_too_long' }
  const area = String(input.area ?? '').trim()
  if (area.length > AREA_MAX) return { ok: false, error: 'area_too_long' }
  if (!(TODO_PRIORITIES as ReadonlyArray<string>).includes(input.priority)) return { ok: false, error: 'bad_priority' }
  if (!(TODO_STATUSES as ReadonlyArray<string>).includes(input.status)) return { ok: false, error: 'bad_status' }
  return {
    ok: true,
    value: { title, notes: notes || null, area: area || null, priority: input.priority as TodoPriority, status: input.status as TodoStatus },
  }
}

/** Still to do (shown first): open, planned, being built. */
export function isActive(s: TodoStatus): boolean {
  return s === 'open' || s === 'planned' || s === 'in_progress'
}

/** Being built first, then planned, open; inside that the most urgent, then the oldest. */
export function sortTodos<T extends Pick<Todo, 'status' | 'priority' | 'created_at'>>(list: ReadonlyArray<T>): T[] {
  const s = (x: T) => TODO_STATUSES.indexOf(x.status)
  const p = (x: T) => TODO_PRIORITIES.indexOf(x.priority)
  return [...list].sort((a, b) => s(a) - s(b) || p(a) - p(b) || a.created_at.localeCompare(b.created_at))
}

export const TODO_VIEWS = ['active', 'done', 'dropped', 'all'] as const
export type TodoView = (typeof TODO_VIEWS)[number]

export function inView(t: Pick<Todo, 'status'>, view: TodoView): boolean {
  if (view === 'all') return true
  if (view === 'active') return isActive(t.status)
  return t.status === view
}
