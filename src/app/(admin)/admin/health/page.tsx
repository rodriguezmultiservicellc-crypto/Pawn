import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import { createAdminClient } from '@/lib/supabase/admin'
import { runHealthChecks } from '@/lib/health/checks-server'
import HealthContent from './content'

export const dynamic = 'force-dynamic'

/**
 * /admin/health — System health (patches/0234): the checks run live on every
 * visit, each scheduled job's last runs, and the daily checkup history.
 * Superadmin only. Read-only but for "Run a checkup now".
 */
export default async function AdminHealthPage() {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (ctx.globalRole !== 'superadmin') redirect('/no-tenant')
  const [{ checks, jobs }, { data: runs }] = await Promise.all([
    runHealthChecks(),
    createAdminClient()
      .from('health_runs')
      .select('id, ran_at, source, critical, warning, alerted')
      .order('ran_at', { ascending: false })
      .limit(30),
  ])
  return (
    <HealthContent
      checks={checks}
      jobs={jobs}
      runs={runs ?? []}
      version={process.env.NEXT_PUBLIC_APP_VERSION ?? 'dev'}
      builtAt={process.env.NEXT_PUBLIC_BUILD_TIME ?? null}
    />
  )
}
