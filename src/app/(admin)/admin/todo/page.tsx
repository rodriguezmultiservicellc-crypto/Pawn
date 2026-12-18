import { requireSuperAdmin } from '@/lib/supabase/guards'
import type { Todo } from '@/lib/admin/todos'
import TodoAdminContent from './content'

export const dynamic = 'force-dynamic'

/** /admin/todo — Sol's list of things to build (patches/0311-0312). Superadmin only. */
export default async function AdminTodoPage() {
  const { admin } = await requireSuperAdmin()
  const { data, error } = await admin
    .from('admin_todos')
    .select('id, title, notes, area, priority, status, added_by_kind, done_at, created_at, updated_at')
    .is('deleted_at', null)
    .order('created_at')
    .limit(1000)
  if (error) console.error('[admin.todo] load', error.message)
  return <TodoAdminContent todos={error ? null : ((data ?? []) as Todo[])} />
}
