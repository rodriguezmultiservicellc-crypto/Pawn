import 'server-only'
import type { NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { authorizeCron } from './auth'

type Handler = (req: NextRequest) => Promise<Response>

/**
 * Every scheduled job (src/app/api/cron/*) is exported through this
 * (patches/0234): `export const GET = withCronLog('job-name', handle)`.
 * A call with the cron secret becomes a cron_runs row — when, how long, the
 * HTTP status, a short error — which Admin > System health reads to tell a
 * job that stopped running from one that runs. A call without the secret is
 * answered 401 here and never logged. Logging can never break the job: a
 * failed insert / update is only written to the server log.
 *
 * The job name is the route's folder name — CRON_JOBS (src/lib/health/jobs.ts)
 * lists the same names, tested against vercel.json.
 */
export function withCronLog(job: string, handle: Handler): Handler {
  return async (req) => {
    if (!authorizeCron(req)) return new Response('unauthorized', { status: 401 })
    const admin = createAdminClient()
    const started = Date.now()
    let runId: string | null = null
    try {
      const { data } = await admin.from('cron_runs').insert({ job }).select('id').single()
      runId = data?.id ?? null
    } catch (err) {
      console.error('[cron.log] start', job, err)
    }

    const finish = async (status: number, error: string | null) => {
      if (!runId) return
      try {
        await admin
          .from('cron_runs')
          .update({
            finished_at: new Date().toISOString(),
            http_status: status,
            ok: status < 400,
            duration_ms: Date.now() - started,
            error: error ? error.slice(0, 500) : null,
          })
          .eq('id', runId)
      } catch (err) {
        console.error('[cron.log] finish', job, err)
      }
    }

    try {
      const res = await handle(req)
      const error = res.status >= 400 ? await res.clone().text().catch(() => `HTTP ${res.status}`) : null
      await finish(res.status, error)
      return res
    } catch (err) {
      await finish(500, err instanceof Error ? err.message : String(err))
      throw err
    }
  }
}
