import { notFound, redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireStaff } from '@/lib/supabase/guards'
import { loadMyTicket } from '@/lib/help/tickets-server'
import ReporterThread from './thread'

/** One of MY problem reports and its answers (patches/0229). Never another person's. */
export default async function MyTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requireStaff(ctx.tenantId)
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const thread = await loadMyTicket(id, ctx.userId)
  if (!thread) notFound()
  const { justRead, ...rest } = thread
  return <ReporterThread thread={rest} justRead={justRead} />
}
