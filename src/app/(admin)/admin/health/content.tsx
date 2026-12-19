'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowsClockwise, CheckCircle, Question, WarningCircle, XCircle } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import type { CheckStatus, HealthCheck, JobRow } from '@/lib/health/checks-server'
import type { JobState } from '@/lib/health/jobs'
import { LABEL, PRIMARY_BTN } from '@/lib/ui/ledger'
import { runCheckupNowAction } from './actions'

const TONE: Record<CheckStatus, { box: string; text: string; Icon: typeof CheckCircle }> = {
  ok: { box: 'border-success/30 bg-success/5', text: 'text-success', Icon: CheckCircle },
  warning: { box: 'border-warning/40 bg-warning/10', text: 'text-warning', Icon: WarningCircle },
  critical: { box: 'border-danger/40 bg-danger/10', text: 'text-danger', Icon: XCircle },
  unknown: { box: 'border-border bg-card', text: 'text-muted', Icon: Question },
}
const JOB_TONE: Record<JobState, string> = {
  ok: 'bg-success/10 text-success',
  failing: 'bg-warning/10 text-warning',
  late: 'bg-danger/10 text-danger',
  not_seen: 'bg-border text-muted',
}

type Run = { id: string; ran_at: string; source: string; critical: number; warning: number; alerted: boolean }

/** Admin > System health (patches/0234). */
export default function HealthContent({
  checks,
  jobs,
  runs,
  version,
  builtAt,
}: {
  checks: HealthCheck[]
  jobs: JobRow[]
  runs: Run[]
  version: string
  builtAt: string | null
}) {
  const { t } = useI18n()
  const h = t.adminHealth
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [note, setNote] = useState<string | null>(null)
  const critical = checks.filter((c) => c.status === 'critical').length
  const warning = checks.filter((c) => c.status === 'warning').length
  const TH = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-[0.08em] text-muted'

  const runNow = () => {
    setNote(null)
    start(async () => {
      const r = await runCheckupNowAction()
      setNote(h.ranNow.replace('{critical}', String(r.critical)).replace('{warning}', String(r.warning)))
      router.refresh()
    })
  }

  const detailOf = (c: HealthCheck): string => {
    const d = h.details[c.key]
    if (c.key === 'email_setup' && c.detail) return h.details.email_setup_missing.replace('{what}', c.detail)
    if (c.key === 'database') return c.ms !== undefined ? d.replace('{ms}', String(c.ms)) : (c.detail ?? '')
    if (c.key === 'style_catalog') {
      const states = h.styleCatalog
      const state = (c.detail ?? 'unreadable') as keyof typeof states
      return (states[state] ?? states.unreadable).replace('{note}', c.note ?? '')
    }
    if (c.key === 'twilio') {
      const states = h.twilio
      if (c.detail === 'ok') return states.ok.replace('{note}', c.note ?? '')
      const state = (c.detail ?? 'error') as keyof typeof states
      return (states[state] ?? states.error).replace('{note}', c.note ?? '')
    }
    if (c.key === 'whatsapp' && c.detail === 'not_set_up') return h.whatsappNotSetUp
    if (c.key === 'easypost' && c.detail === 'not_set_up') return h.easypostNotSetUp
    if (c.key === 'easypost' && c.detail === 'no_webhook') return h.easypostNoWebhook
    if (c.key === 'hosting') {
      if (c.detail === 'not_set_up') return h.hostingNotSetUp
      return d.replace('{state}', c.detail ?? '?').replace('{n}', String(c.count ?? 0))
    }
    return d.replace('{n}', String(c.count ?? 0))
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h1 className="font-display text-2xl font-bold text-foreground">{h.title}</h1>
          <p className="mt-1 text-sm text-muted">{h.subtitle}</p>
          <p className="mt-1 font-mono text-xs text-muted">
            {h.version.replace('{v}', version === 'dev' ? 'dev' : version.slice(0, 7))}
            {builtAt ? ` · ${h.deployed.replace('{when}', shortDateTime(builtAt, timeZone))}` : ''}
          </p>
        </div>
        <button type="button" onClick={runNow} disabled={pending} className={`${PRIMARY_BTN} h-11`}>
          <ArrowsClockwise size={16} weight="bold" />
          {pending ? h.running : h.runNow}
        </button>
      </header>

      <p
        className={`rounded-xl border px-4 py-3 text-sm font-semibold ${
          critical ? TONE.critical.box : warning ? TONE.warning.box : TONE.ok.box
        } ${critical ? 'text-danger' : warning ? 'text-warning' : 'text-success'}`}
        role="status"
      >
        {critical || warning
          ? h.summary.replace('{critical}', String(critical)).replace('{warning}', String(warning))
          : h.allGood}
        {note ? <span className="ml-2 font-normal text-muted">· {note}</span> : null}
      </p>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {checks.map((c) => {
          const tone = TONE[c.status]
          return (
            <article key={c.key} className={`rounded-xl border p-4 ${tone.box}`}>
              <div className="flex items-center gap-2">
                <tone.Icon size={18} weight="bold" className={tone.text} />
                <h2 className="font-semibold text-foreground">{h.checks[c.key]}</h2>
              </div>
              <p className="mt-1 text-sm text-text-secondary">{detailOf(c)}</p>
              <p className="mt-1 text-xs text-muted">{h.help[c.key]}</p>
            </article>
          )
        })}
      </section>

      <section className="space-y-2">
        <h2 className={LABEL}>{h.jobsTitle}</h2>
        <p className="text-xs text-muted">{h.jobsHelp}</p>
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[820px] border-collapse text-sm">
            <thead className="bg-background">
              <tr className="border-b border-border">
                <th className={TH}>{h.jobCols.job}</th>
                <th className={TH}>{h.jobCols.state}</th>
                <th className={TH}>{h.jobCols.lastOk}</th>
                <th className={TH}>{h.jobCols.runs}</th>
                <th className={TH}>{h.jobCols.error}</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.job} className="border-b border-border align-top last:border-b-0">
                  <td className="px-3 py-2 font-mono text-xs text-foreground">{j.job}</td>
                  <td className="px-3 py-2">
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${JOB_TONE[j.state]}`}>
                      {h.jobStates[j.state]}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted">
                    {j.lastOkAt ? shortDateTime(j.lastOkAt, timeZone) : '—'}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-muted">
                    {j.runs24h}
                    {j.fails24h ? <span className="text-danger"> / {h.failed.replace('{n}', String(j.fails24h))}</span> : null}
                  </td>
                  <td className="max-w-[360px] break-words px-3 py-2 text-xs text-danger">{j.lastError ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className={LABEL}>{h.historyTitle}</h2>
        {runs.length === 0 ? (
          <p className="text-sm text-muted">{h.noHistory}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full min-w-[560px] border-collapse text-sm">
              <thead className="bg-background">
                <tr className="border-b border-border">
                  <th className={TH}>{h.historyCols.when}</th>
                  <th className={TH}>{h.historyCols.source}</th>
                  <th className={TH}>{h.historyCols.critical}</th>
                  <th className={TH}>{h.historyCols.warning}</th>
                  <th className={TH}>{h.historyCols.alert}</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-b border-border last:border-b-0">
                    <td className="px-3 py-2 font-mono text-xs text-foreground">{shortDateTime(r.ran_at, timeZone)}</td>
                    <td className="px-3 py-2 text-xs text-muted">{r.source === 'cron' ? h.sourceCron : h.sourceManual}</td>
                    <td className={`px-3 py-2 font-mono text-xs ${r.critical ? 'font-bold text-danger' : 'text-muted'}`}>{r.critical}</td>
                    <td className={`px-3 py-2 font-mono text-xs ${r.warning ? 'font-bold text-warning' : 'text-muted'}`}>{r.warning}</td>
                    <td className="px-3 py-2 text-xs text-muted">{r.alerted ? h.alertSent : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
