'use server'

import { revalidatePath } from 'next/cache'
import { requireSuperAdmin } from '@/lib/supabase/guards'
import { cleanTodo, TODO_STATUSES, type TodoError, type TodoInput, type TodoStatus } from '@/lib/admin/todos'

/**
 * Admin > To-do (patches/0311-0312). Superadmin only; the table has RLS on
 * with no policy, so the service role AFTER requireSuperAdmin(). An item is
 * removed with deleted_at, never deleted. Items written here are
 * added_by_kind 'admin'; the Claude session adds its own with scripts/todos.mjs.
 */

export type TodoResult = { ok: true } | { ok: false; error: TodoError | 'not_found' | 'failed' }

const UUID = /^[0-9a-f-]{36}$/i

export async function createTodoAction(input: TodoInput): Promise<TodoResult> {
  const { admin, userId } = await requireSuperAdmin()
  const c = cleanTodo(input)
  if (!c.ok) return c
  const { error } = await admin.from('admin_todos').insert({ ...c.value, added_by_kind: 'admin', created_by: userId, updated_by: userId })
  if (error) {
    console.error('[admin.todo] create', error.message)
    return { ok: false, error: 'failed' }
  }
  revalidatePath('/admin/todo')
  return { ok: true }
}

export async function updateTodoAction(id: string, input: TodoInput): Promise<TodoResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!UUID.test(id)) return { ok: false, error: 'not_found' }
  const c = cleanTodo(input)
  if (!c.ok) return c
  const { data, error } = await admin.from('admin_todos').update({ ...c.value, updated_by: userId }).eq('id', id).is('deleted_at', null).select('id')
  if (error || !data?.length) return { ok: false, error: error ? 'failed' : 'not_found' }
  revalidatePath('/admin/todo')
  return { ok: true }
}

export async function setTodoStatusAction(id: string, status: TodoStatus): Promise<TodoResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!UUID.test(id) || !(TODO_STATUSES as ReadonlyArray<string>).includes(status)) return { ok: false, error: 'not_found' }
  const { data, error } = await admin.from('admin_todos').update({ status, updated_by: userId }).eq('id', id).is('deleted_at', null).select('id')
  if (error || !data?.length) return { ok: false, error: error ? 'failed' : 'not_found' }
  revalidatePath('/admin/todo')
  return { ok: true }
}

export async function removeTodoAction(id: string): Promise<TodoResult> {
  const { admin, userId } = await requireSuperAdmin()
  if (!UUID.test(id)) return { ok: false, error: 'not_found' }
  const { data, error } = await admin
    .from('admin_todos')
    .update({ deleted_at: new Date().toISOString(), updated_by: userId })
    .eq('id', id)
    .is('deleted_at', null)
    .select('id')
  if (error || !data?.length) return { ok: false, error: error ? 'failed' : 'not_found' }
  revalidatePath('/admin/todo')
  return { ok: true }
}
