import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { loadAdminAssistant } from '@/lib/assistant/admin-server'
import AssistantAdminContent from './content'

export const dynamic = 'force-dynamic'

/** /admin/assistant — the help assistant: stores, settings, what it could not answer, cost (rule 67). Superadmin only. */
export default async function AdminAssistantPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  return <AssistantAdminContent data={await loadAdminAssistant()} />
}
