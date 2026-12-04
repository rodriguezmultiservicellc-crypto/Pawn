'use client'

import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { DownloadSimple } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { shortDateTime } from '@/lib/format/money'
import type { ExportJob } from '@/lib/data-export/server'

/**
 * A store's data exports (patches/0201): "Prepare a new export" and the list,
 * each finished one downloadable through a 1-hour link made on click. One
 * panel for Settings → Data (owner) and Admin → Tenants → store (superadmin).
 * While one is being made the list refreshes itself.
 */
export function ExportJobsPanel({
  jobs,
  onRequest,
  onDownload,
}: {
  jobs: ExportJob[]
  onRequest: () => Promise<{ ok: true; existing: boolean } | { ok: false }>
  onDownload: (jobId: string) => Promise<{ ok: true; url: string } | { ok: false }>
}) {
  const { t } = useI18n()
  const d = t.dataExport
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const working = jobs.some((j) => j.status === 'queued' || j.status === 'running')

  useEffect(() => {
    if (!working) return
    const id = setInterval(() => router.refresh(), 5000)
    return () => clearInterval(id)
  }, [working, router])

  function request() {
    setMsg(null)
    start(async () => {
      const res = await onRequest()
      setMsg(res.ok ? { ok: true, text: res.existing ? d.alreadyRunning : d.started } : { ok: false, text: d.failed })
      router.refresh()
    })
  }

  function download(id: string) {
    setMsg(null)
    start(async () => {
      const res = await onDownload(id)
      if (res.ok) window.location.assign(res.url)
      else setMsg({ ok: false, text: d.downloadFailed })
    })
  }

  const size = (b: number | null) => (b == null ? '—' : b < 1024 * 1024 ? `${Math.ceil(b / 1024)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={request}
          disabled={pending || working}
          className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
        >
          {working ? d.making : d.request}
        </button>
        {/* "Preparing…" only while one is being made; an error stays until the next try. */}
        {msg && (!msg.ok || working) ? <span className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</span> : null}
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs uppercase tracking-wide text-muted">
              <th className="px-4 py-3 font-semibold">{d.colRequested}</th>
              <th className="px-4 py-3 font-semibold">{d.colWhy}</th>
              <th className="px-4 py-3 font-semibold">{d.colStatus}</th>
              <th className="px-4 py-3 font-semibold">{d.colContents}</th>
              <th className="px-4 py-3" aria-label="download" />
            </tr>
          </thead>
          <tbody>
            {jobs.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted">
                  {d.empty}
                </td>
              </tr>
            ) : (
              jobs.map((j) => (
                <tr key={j.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3 font-mono text-xs text-foreground">{shortDateTime(j.requestedAt, timeZone)}</td>
                  <td className="px-4 py-3 text-foreground">{d.reasons[j.reason]}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-xs font-semibold ${
                        j.status === 'done' ? 'text-success' : j.status === 'failed' ? 'text-danger' : 'text-info'
                      }`}
                    >
                      {d.statuses[j.status]}
                    </span>
                    {j.status === 'failed' && j.error ? <div className="max-w-xs truncate text-[11px] text-muted">{j.error}</div> : null}
                  </td>
                  <td className="px-4 py-3 text-xs text-text-secondary">
                    {j.status === 'done'
                      ? d.contents
                          .replace('{rows}', (j.rows ?? 0).toLocaleString('en-US'))
                          .replace('{files}', (j.files ?? 0).toLocaleString('en-US'))
                          .replace('{size}', size(j.sizeBytes))
                      : '—'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {j.status === 'done' ? (
                      <button
                        type="button"
                        onClick={() => download(j.id)}
                        disabled={pending}
                        className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-background disabled:opacity-50"
                      >
                        <DownloadSimple size={14} /> {d.download}
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
