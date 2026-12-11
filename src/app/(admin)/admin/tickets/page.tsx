import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { adminListTickets } from '@/lib/help/tickets-server'
import { TICKET_STATUSES, type TicketStatus } from '@/lib/help/tickets'
import AdminTicketsContent, { type Filter } from './content'

export const dynamic = 'force-dynamic'

/** /admin/tickets — problem reports from shop staff (patches/0229). Superadmin only. */
export default async function AdminTicketsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  const { status } = await searchParams
  const filter: Filter =
    status === 'all' || (TICKET_STATUSES as ReadonlyArray<string>).includes(status ?? '')
      ? (status as TicketStatus | 'all')
      : 'active'
  const rows = await adminListTickets(filter)
  return (
    <AdminTicketsContent
      filter={filter}
      rows={rows.map((r) => ({
        id: r.id,
        ref: r.ref,
        subject: r.subject,
        shop: r.shop,
        reporter: r.reporter,
        severity: r.severity,
        status: r.status,
        admin_unread: r.admin_unread,
        last_activity_at: r.last_activity_at,
      }))}
    />
  )
}
