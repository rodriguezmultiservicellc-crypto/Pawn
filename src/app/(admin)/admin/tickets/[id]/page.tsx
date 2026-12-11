import { notFound, redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { adminLoadTicket } from '@/lib/help/tickets-server'
import AdminTicketThread from './thread'

export const dynamic = 'force-dynamic'

/** One problem report, answered by the platform operator (patches/0229). */
export default async function AdminTicketPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const loaded = await adminLoadTicket(id)
  if (!loaded) notFound()
  const { shop, reporter, reporterEmail, ...thread } = loaded
  return <AdminTicketThread thread={thread} shop={shop} reporter={reporter} reporterEmail={reporterEmail} />
}
