import 'server-only'

import { createAdminClient } from '@/lib/supabase/admin'
import { sendOperatorEmail } from '@/lib/email/platform'
import { getPlatformContact } from '@/lib/platform/contact-server'
import { appBaseUrl } from '@/lib/store/orders'
import { styleCatalogHealth } from '@/lib/storefront/style-catalog-server'
import { CRON_JOBS, jobState, type JobState } from './jobs'
import { checkPlatformTwilio, TWILIO_LOW_BALANCE } from '@/lib/twilio/platform'
import { kapsoConfigured } from '@/lib/whatsapp/kapso-client'
import { easyPostKey, easyPostWebhookState } from '@/lib/shipping/webhook-server'
import { retellWebhookKey } from '@/lib/voice/calls-server'

/**
 * Admin > System health (patches/0234): the checks, run live by the page and
 * once a day by /api/cron/health-check (which keeps them in health_runs and
 * emails Sol Jewelry Suite's contact when one is critical). Service role: call only
 * after requireSuperAdmin() or the cron secret. A check that cannot read its
 * table says so (`unknown`) — it never reports "ok" on a failed read.
 */

export type CheckStatus = 'ok' | 'warning' | 'critical' | 'unknown'
export type CheckKey =
  | 'database'
  | 'email_setup'
  | 'email_failed'
  | 'text_failed'
  | 'jobs'
  | 'card_refunds'
  | 'reader_charges'
  | 'leadsonline'
  | 'data_exports'
  | 'urgent_tickets'
  | 'hosting'
  | 'style_catalog'
  | 'twilio'
  | 'whatsapp'
  | 'retell'
  | 'easypost'

/** `note`: free text shown with the detail (style_catalog: the version or the last error). */
export type HealthCheck = { key: CheckKey; status: CheckStatus; count?: number; ms?: number; detail?: string; note?: string }

export type JobRow = {
  job: string
  state: JobState
  lastOkAt: string | null
  lastRunAt: string | null
  lastError: string | null
  runs24h: number
  fails24h: number
}

const DAY = 24 * 3_600_000

export async function runHealthChecks(): Promise<{ checks: HealthCheck[]; jobs: JobRow[] }> {
  const admin = createAdminClient()
  const now = Date.now()
  const since24 = new Date(now - DAY).toISOString()
  const since3d = new Date(now - 3 * DAY).toISOString()
  const since7d = new Date(now - 7 * DAY).toISOString()
  const since30d = new Date(now - 30 * DAY).toISOString()

  const count = async (
    run: () => PromiseLike<{ count: number | null; error: { message: string } | null }>,
  ): Promise<number | null> => {
    const { count: n, error } = await run()
    if (error) {
      console.error('[health] count', error.message)
      return null
    }
    return n ?? 0
  }
  const byCount = (key: CheckKey, n: number | null, warnAt: number, critAt: number | null): HealthCheck =>
    n === null
      ? { key, status: 'unknown' }
      : { key, count: n, status: critAt !== null && n >= critAt ? 'critical' : n >= warnAt ? 'warning' : 'ok' }

  // Database: answers, and how fast.
  const t0 = Date.now()
  const db = await admin.from('tenants').select('id', { count: 'exact', head: true })
  const database: HealthCheck = db.error
    ? { key: 'database', status: 'critical', detail: db.error.message }
    : { key: 'database', status: Date.now() - t0 > 1500 ? 'warning' : 'ok', ms: Date.now() - t0 }

  // Names of what is missing (never the values).
  const missing = [
    process.env.RESEND_API_KEY ? null : 'RESEND_API_KEY',
    process.env.RESEND_PLATFORM_FROM_EMAIL || process.env.RESEND_FROM_EMAIL ? null : 'RESEND_PLATFORM_FROM_EMAIL',
  ].filter((x): x is string => !!x)
  const emailSetup: HealthCheck = missing.length
    ? { key: 'email_setup', status: 'critical', detail: missing.join(', ') }
    : { key: 'email_setup', status: 'ok' }

  const [emailFailed, textFailed, refunds, charges, leads, exportsFailed, urgent] = await Promise.all([
    count(() =>
      admin.from('message_log').select('id', { count: 'exact', head: true }).eq('channel', 'email').eq('status', 'failed').gte('created_at', since24),
    ),
    count(() =>
      admin.from('message_log').select('id', { count: 'exact', head: true }).in('channel', ['sms', 'whatsapp']).eq('status', 'failed').gte('created_at', since24),
    ),
    // A card part of a return Stripe did not refund: a customer is owed money.
    count(() =>
      admin.from('return_card_refunds').select('id', { count: 'exact', head: true }).eq('status', 'failed').gte('created_at', since30d),
    ),
    // A reader charge that took the card but booked nothing (rule 55).
    count(() =>
      admin.from('reader_charges').select('id', { count: 'exact', head: true }).eq('status', 'not_booked').gte('created_at', since30d),
    ),
    count(() =>
      admin.from('leadsonline_submissions').select('id', { count: 'exact', head: true }).eq('ok', false).eq('environment', 'production').gte('created_at', since3d),
    ),
    count(() =>
      admin.from('data_export_jobs').select('id', { count: 'exact', head: true }).eq('status', 'failed').gte('requested_at', since7d),
    ),
    count(() =>
      admin.from('support_tickets').select('id', { count: 'exact', head: true }).eq('severity', 'high').in('status', ['open', 'in_progress']),
    ),
  ])

  const jobs = await jobRows(now)
  const late = jobs.filter((j) => j.state === 'late').length
  const failing = jobs.filter((j) => j.state === 'failing').length
  const jobsCheck: HealthCheck = {
    key: 'jobs',
    status: late > 0 ? 'critical' : failing > 0 ? 'warning' : 'ok',
    count: late + failing,
  }

  return {
    checks: [
      database,
      emailSetup,
      byCount('email_failed', emailFailed, 1, 10),
      byCount('text_failed', textFailed, 1, 10),
      jobsCheck,
      byCount('card_refunds', refunds, 1, 1),
      byCount('reader_charges', charges, 1, null),
      byCount('leadsonline', leads, 1, 5),
      byCount('data_exports', exportsFailed, 1, null),
      byCount('urgent_tickets', urgent, 1, null),
      await hostingCheck(),
      { key: 'style_catalog', ...(await styleCatalogHealth()) },
      await twilioCheck(),
      whatsappCheck(),
      await retellCheck(),
      await easyPostCheck(),
    ],
    jobs,
  }
}

/** Each job's last success / last run in the log (kept 14 days). */
async function jobRows(now: number): Promise<JobRow[]> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('cron_runs')
    .select('job, started_at, ok, error')
    .gte('started_at', new Date(now - 14 * DAY).toISOString())
    .order('started_at', { ascending: false })
    .limit(20000)
  if (error) console.error('[health] cron_runs', error.message)
  const runs = data ?? []
  // When logging began (the oldest row kept, else now): a job is only "late"
  // once it has had a full gap to run since then.
  const since = runs.length ? Date.parse(runs[runs.length - 1].started_at) : now
  return Object.keys(CRON_JOBS).map((job) => {
    const mine = runs.filter((r) => r.job === job)
    const lastOk = mine.find((r) => r.ok === true) ?? null
    const lastDone = mine.find((r) => r.ok !== null) ?? null
    const day = mine.filter((r) => Date.parse(r.started_at) >= now - DAY)
    return {
      job,
      state: jobState(job, lastOk ? Date.parse(lastOk.started_at) : null, lastDone ? lastDone.ok : null, now, since),
      lastOkAt: lastOk?.started_at ?? null,
      lastRunAt: mine[0]?.started_at ?? null,
      lastError: lastDone && lastDone.ok === false ? lastDone.error : null,
      runs24h: day.length,
      fails24h: day.filter((r) => r.ok === false).length,
    }
  })
}

/**
 * Sol's own key on RMS's Twilio account (rule 17): it answers, the account is
 * active, and its balance — every store's texts stop when it runs out. Not set
 * up = "unknown" (stores still text with their own settings).
 */
async function twilioCheck(): Promise<HealthCheck> {
  const r = await checkPlatformTwilio()
  if (r.status === 'not_set_up') return { key: 'twilio', status: 'unknown', detail: 'not_set_up' }
  if (r.status !== 'ok') return { key: 'twilio', status: 'critical', detail: r.status, note: r.detail }
  const low = r.balance !== null && r.balance < TWILIO_LOW_BALANCE
  return {
    key: 'twilio',
    status: low ? 'warning' : 'ok',
    detail: 'ok',
    note: `${r.name} · ${r.balance === null ? '?' : `${r.balance.toFixed(2)} ${r.currency ?? ''}`.trim()}`,
  }
}

/**
 * WhatsApp through RMS's Kapso account (rule 80): the key is set on Vercel.
 * Not set = "unknown" (stores send texts instead). Failed WhatsApp sends are
 * in "Texts that failed".
 */
function whatsappCheck(): HealthCheck {
  return kapsoConfigured() ? { key: 'whatsapp', status: 'ok', detail: 'ok' } : { key: 'whatsapp', status: 'unknown', detail: 'not_set_up' }
}

/**
 * AI phone answering through RMS's Retell account (patches/0317): the key that
 * signs its webhooks is set on Vercel. Not set = "unknown" while no store has it
 * on, "critical" once one does (every call it answers would be refused).
 */
async function retellCheck(): Promise<HealthCheck> {
  if (retellWebhookKey()) return { key: 'retell', status: 'ok', detail: 'ok' }
  const { count, error } = await createAdminClient().from('tenants').select('id', { count: 'exact', head: true }).eq('has_voice_answering', true)
  if (error) return { key: 'retell', status: 'unknown', detail: 'not_set_up' }
  return { key: 'retell', status: (count ?? 0) > 0 ? 'critical' : 'unknown', detail: 'not_set_up' }
}

/**
 * Shipping labels through RMS's EasyPost account (patches/0339): Sol's key is
 * set on Vercel, and Sol's own webhook is registered for its mode (made at the
 * first label bought). No key = "unknown" while no store has labels on,
 * "critical" once one does; no webhook = a warning (tracking only updates on
 * Update tracking).
 */
async function easyPostCheck(): Promise<HealthCheck> {
  const key = easyPostKey()
  if (!key) {
    const { count, error } = await createAdminClient().from('tenants').select('id', { count: 'exact', head: true }).eq('has_shipping_labels', true)
    if (error) return { key: 'easypost', status: 'unknown', detail: 'not_set_up' }
    return { key: 'easypost', status: (count ?? 0) > 0 ? 'critical' : 'unknown', detail: 'not_set_up' }
  }
  const hook = await easyPostWebhookState(key)
  if (hook === 'ok') return { key: 'easypost', status: 'ok', detail: 'ok' }
  return { key: 'easypost', status: hook === 'missing' ? 'warning' : 'unknown', detail: 'no_webhook' }
}

/**
 * Vercel's latest production deploy, when VERCEL_API_TOKEN (read-only),
 * VERCEL_PROJECT_ID and VERCEL_TEAM_ID are set; else "unknown" (not set up).
 */
async function hostingCheck(): Promise<HealthCheck> {
  const token = process.env.VERCEL_API_TOKEN
  const project = process.env.VERCEL_PROJECT_ID
  const team = process.env.VERCEL_TEAM_ID
  if (!token || !project || !team) return { key: 'hosting', status: 'unknown', detail: 'not_set_up' }
  try {
    const res = await fetch(
      `https://api.vercel.com/v6/deployments?projectId=${encodeURIComponent(project)}&teamId=${encodeURIComponent(team)}&target=production&limit=10`,
      { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(8000) },
    )
    if (!res.ok) return { key: 'hosting', status: 'unknown', detail: `HTTP ${res.status}` }
    const body = (await res.json()) as { deployments?: Array<{ state?: string; readyState?: string }> }
    const list = body.deployments ?? []
    const state = list[0]?.readyState ?? list[0]?.state ?? 'UNKNOWN'
    const failed = list.filter((d) => (d.readyState ?? d.state) === 'ERROR').length
    return {
      key: 'hosting',
      status: state === 'READY' ? (failed > 0 ? 'warning' : 'ok') : state === 'ERROR' ? 'critical' : 'warning',
      count: failed,
      detail: state,
    }
  } catch (err) {
    return { key: 'hosting', status: 'unknown', detail: err instanceof Error ? err.message : 'error' }
  }
}

/**
 * One checkup kept in health_runs; Sol Jewelry Suite's contact is emailed when a check
 * is critical (cron only). Old cron_runs rows (> 14 days) are removed here.
 */
export async function recordHealthRun(source: 'cron' | 'manual'): Promise<{ critical: number; warning: number }> {
  const admin = createAdminClient()
  const { checks, jobs } = await runHealthChecks()
  const critical = checks.filter((c) => c.status === 'critical').length
  const warning = checks.filter((c) => c.status === 'warning').length

  let alerted = false
  if (source === 'cron' && critical > 0) {
    try {
      const contact = await getPlatformContact()
      if (contact.email) {
        const bad = checks.filter((c) => c.status === 'critical').map((c) => c.key)
        const lateJobs = jobs.filter((j) => j.state === 'late').map((j) => j.job)
        const url = `${appBaseUrl()}/admin/health`
        const lines = [...bad.map((k) => `• ${k}`), ...(lateJobs.length ? [`Late jobs: ${lateJobs.join(', ')}`] : [])]
        const r = await sendOperatorEmail({
          to: contact.email,
          subject: `[Sol Jewelry Suite health] ${critical} critical`,
          html: `<p><strong>Sol Jewelry Suite daily checkup: ${critical} critical, ${warning} warning.</strong></p><p>${lines.join('<br>')}</p><p><a href="${url}">${url}</a></p>`,
          text: `Sol Jewelry Suite daily checkup: ${critical} critical, ${warning} warning.\n\n${lines.join('\n')}\n\n${url}`,
        })
        alerted = r.ok
      }
    } catch (err) {
      console.error('[health] alert', err)
    }
  }

  const { error } = await admin.from('health_runs').insert({
    source,
    critical,
    warning,
    results: JSON.parse(JSON.stringify({ checks, jobs })),
    alerted,
  })
  if (error) console.error('[health] record', error.message)
  const cut = new Date(Date.now() - 14 * DAY).toISOString()
  const pruned = await admin.from('cron_runs').delete().lt('started_at', cut)
  if (pruned.error) console.error('[health] prune', pruned.error.message)
  return { critical, warning }
}
