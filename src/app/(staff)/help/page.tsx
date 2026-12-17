import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { requireStaff } from '@/lib/supabase/guards'
import { createAdminClient } from '@/lib/supabase/admin'
import { listMyTickets } from '@/lib/help/tickets-server'
import { loadStoreWhatsNew } from '@/lib/help/whats-new-server'
import HelpContent from './content'

/**
 * Help & updates (patches/0229; Eddy, 2026-12-10). Every staff member sees
 * What's new; "Report a problem" needs 'help.report_problem' (every role by
 * default). Their own reports are listed even without it, so an answer to
 * one filed earlier is never lost.
 */
export default async function HelpPage({ searchParams }: { searchParams: Promise<{ tab?: string; r?: string }> }) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  await requireStaff(ctx.tenantId)
  const { tab, r } = await searchParams

  const [{ data: profile }, tickets, entries] = await Promise.all([
    createAdminClient().from('profiles').select('whats_new_seen').eq('id', ctx.userId).maybeSingle(),
    listMyTickets(ctx.userId),
    // The code's entries plus any admin update pushed to stores.
    loadStoreWhatsNew(),
  ])

  return (
    <HelpContent
      // The header button adds r= so a picture it took opens a fresh form.
      key={r ?? 'help'}
      initialTab={tab === 'report' ? 'report' : 'new'}
      seen={profile?.whats_new_seen ?? null}
      entries={entries}
      canReport={ctx.can('help.report_problem')}
      tickets={tickets.map((t) => ({
        id: t.id,
        ref: t.ref,
        subject: t.subject,
        status: t.status,
        created_at: t.created_at,
        reporter_unread: t.reporter_unread,
      }))}
      version={process.env.NEXT_PUBLIC_APP_VERSION ?? 'dev'}
      builtAt={process.env.NEXT_PUBLIC_BUILD_TIME ?? null}
    />
  )
}
