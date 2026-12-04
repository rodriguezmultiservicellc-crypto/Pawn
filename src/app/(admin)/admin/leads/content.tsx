'use client'

import { Fragment, useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowSquareOut,
  AddressBook,
  ArrowsClockwise,
  Buildings,
  DownloadSimple,
  Trash,
  X,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { LEAD_STATUSES, SUNBIZ_MIN_START_DATE, type LeadStatus, type SunbizConfig } from '@/lib/sunbiz/config'
import { isOlderFiling, sunbizSearchUrl } from '@/lib/sunbiz/keywords'
import type { SunbizSyncResult } from '@/lib/sunbiz/sync'
import {
  deleteLeadAction,
  rescanSunbizAction,
  saveSunbizConfigAction,
  syncSunbizNowAction,
  updateLeadNotesAction,
  updateLeadStatusAction,
} from './actions'
import { addSunbizLeadToCrmAction } from '../crm/actions'
import { shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

export type LeadRow = {
  id: string
  doc_number: string
  name: string
  status_code: string | null
  filing_type: string | null
  principal_address: string | null
  principal_city: string | null
  principal_zip: string | null
  mailing_address: string | null
  mailing_city: string | null
  file_date: string | null
  source_file: string
  matched_keywords: string[]
  lead_status: LeadStatus
  notes: string | null
  created_at: string
}

export type ProcessedFileRow = {
  filename: string
  processed_at: string
  records_count: number
  matched_count: number
  inserted_count: number
}

const INPUT =
  'rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'
const BTN =
  'inline-flex items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground hover:bg-background disabled:opacity-50'

export default function LeadsContent({
  leads,
  files,
  config,
  catalog,
  crmBySunbiz,
}: {
  /** Sunbiz lead id → CRM lead id, for leads already in the CRM. */
  crmBySunbiz: Record<string, string>
  leads: LeadRow[]
  files: ProcessedFileRow[]
  config: SunbizConfig
  catalog: Array<{ label: string; core: boolean }>
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const l = t.sunbizLeads
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [status, setStatus] = useState<'all' | LeadStatus>('all')
  const [keyword, setKeyword] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [sync, setSync] = useState<SunbizSyncResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: leads.length }
    for (const s of LEAD_STATUSES) c[s] = 0
    for (const r of leads) c[r.lead_status] = (c[r.lead_status] ?? 0) + 1
    return c
  }, [leads])

  const keywords = useMemo(
    () => [...new Set(leads.flatMap((r) => r.matched_keywords))].sort(),
    [leads],
  )

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase()
    return leads.filter(
      (r) =>
        (status === 'all' || r.lead_status === status) &&
        (!keyword || r.matched_keywords.includes(keyword)) &&
        (!term ||
          [r.name, r.doc_number, r.principal_city, r.principal_zip]
            .filter(Boolean)
            .some((v) => v!.toLowerCase().includes(term))),
    )
  }, [leads, status, keyword, q])

  const lastSync = files[0]?.processed_at ?? null

  function run(fn: () => Promise<SunbizSyncResult>) {
    setError(null)
    startTransition(async () => {
      const r = await fn()
      setSync(r)
      router.refresh()
    })
  }

  function act(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null)
    startTransition(async () => {
      const r = await fn()
      if (!r.ok) setError(l.saveFailed)
      router.refresh()
    })
  }

  function exportCsv() {
    const head = [
      'found_at', 'document_number', 'name', 'status', 'filing_type', 'file_date',
      'principal_address', 'principal_city', 'principal_zip', 'matched_keywords',
      'lead_status', 'notes', 'sunbiz_url',
    ]
    // A company name or a note that starts with = + - @ would run as a formula
    // in Excel / Sheets: a leading ' shows it as text (as csvSafeText does in
    // lib/reports/http.ts, which a client component does not import).
    const safe = (s: string) => (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(\.\d+)?$/.test(s) ? `'${s}` : s)
    const cell = (v: string | null | undefined) => `"${safe(v ?? '').replaceAll('"', '""')}"`
    const lines = shown.map((r) =>
      [
        r.created_at, r.doc_number, r.name, r.status_code, r.filing_type, r.file_date,
        r.principal_address, r.principal_city, r.principal_zip, r.matched_keywords.join('; '),
        r.lead_status, r.notes, sunbizSearchUrl(r.name),
      ].map(cell).join(','),
    )
    const blob = new Blob([[head.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `sunbiz-leads-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display flex items-center gap-2 text-2xl font-bold text-foreground">
          <Buildings size={22} weight="bold" />
          {l.title}
        </h1>
        <p className="mt-1 text-sm text-muted">{l.subtitle}</p>
      </header>

      {/* Sync bar */}
      <section className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4">
        <button type="button" className={BTN} disabled={pending} onClick={() => run(syncSunbizNowAction)}>
          <ArrowsClockwise size={16} weight="bold" />
          {pending ? l.syncing : l.syncNow}
        </button>
        <span className="text-sm text-muted">
          {l.lastSync}: {lastSync ? shortDateTime(lastSync, timeZone) : l.never}
        </span>
        {sync ? (
          <span className={`text-sm ${sync.ok ? 'text-foreground' : 'text-danger'}`}>
            {sync.ok
              ? l.syncResult
                  .replace('{files}', String(sync.processedFiles.length))
                  .replace('{matched}', String(sync.totalMatched))
                  .replace('{added}', String(sync.totalInserted))
              : `${l.syncFailed} ${sync.error === 'no_keywords' ? l.noKeywords : (sync.error ?? '')}`}
          </span>
        ) : null}
        {sync && sync.remainingFiles > 0 ? (
          <button type="button" className={BTN} disabled={pending} onClick={() => run(syncSunbizNowAction)}>
            {l.continue.replace('{n}', String(sync.remainingFiles))}
          </button>
        ) : null}
        <button type="button" className={`${BTN} ml-auto`} onClick={exportCsv} disabled={shown.length === 0}>
          <DownloadSimple size={16} weight="bold" />
          {l.exportCsv}
        </button>
      </section>

      {error ? <p className="text-sm text-danger">{error}</p> : null}

      {/* Filters */}
      <section className="flex flex-wrap items-center gap-2">
        {(['all', ...LEAD_STATUSES] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatus(s)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${
              status === s ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground'
            }`}
          >
            {s === 'all' ? l.all : l.statuses[s]} ({counts[s] ?? 0})
          </button>
        ))}
        <select className={INPUT} value={keyword} onChange={(e) => setKeyword(e.target.value)} aria-label={l.keyword}>
          <option value="">{l.allKeywords}</option>
          {keywords.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <input
          className={`${INPUT} min-w-56 flex-1`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={l.searchPlaceholder}
        />
      </section>

      {/* Leads */}
      <section className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-background text-left text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-medium">{l.colFound}</th>
              <th className="px-3 py-2 font-medium">{l.colName}</th>
              <th className="px-3 py-2 font-medium">{l.colDoc}</th>
              <th className="px-3 py-2 font-medium">{l.colFiled}</th>
              <th className="px-3 py-2 font-medium">{l.colPlace}</th>
              <th className="px-3 py-2 font-medium">{l.colStatus}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-muted">
                  {leads.length === 0 ? l.emptyAll : l.emptyFiltered}
                </td>
              </tr>
            ) : null}
            {shown.map((r) => (
              <Fragment key={r.id}>
                <tr className="border-t border-border align-top">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted">
                    {r.created_at.slice(0, 10)}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="text-left font-semibold text-foreground hover:text-blue"
                        onClick={() => setOpen(open === r.id ? null : r.id)}
                      >
                        {r.name}
                      </button>
                      <a
                        href={sunbizSearchUrl(r.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue"
                        title={l.openSunbiz}
                        aria-label={l.openSunbiz}
                      >
                        <ArrowSquareOut size={14} weight="bold" />
                      </a>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {r.matched_keywords.map((k) => (
                        <span key={k} className="rounded-full bg-info/10 px-2 py-0.5 text-[11px] text-foreground">
                          {k}
                        </span>
                      ))}
                      {isOlderFiling(r.file_date, r.source_file) ? (
                        <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] text-foreground" title={l.olderFilingHelp}>
                          {l.olderFiling}
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{r.doc_number}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{r.file_date ?? '—'}</td>
                  <td className="px-3 py-2 text-xs">
                    {[r.principal_city, r.principal_zip].filter(Boolean).join(' ') || '—'}
                  </td>
                  <td className="px-3 py-2">
                    <select
                      className={`${INPUT} py-1 text-xs`}
                      value={r.lead_status}
                      disabled={pending}
                      aria-label={l.colStatus}
                      onChange={(e) => act(() => updateLeadStatusAction(r.id, e.target.value))}
                    >
                      {LEAD_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {l.statuses[s]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {crmBySunbiz[r.id] ? (
                      <Link
                        href={`/admin/crm/${crmBySunbiz[r.id]}`}
                        className="mr-3 inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-1 text-xs font-semibold text-foreground hover:underline"
                      >
                        <AddressBook size={14} weight="bold" /> {t.crm.inCrm}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => {
                          setError(null)
                          startTransition(async () => {
                            const res = await addSunbizLeadToCrmAction(r.id)
                            if (res.ok) router.push(`/admin/crm/${res.id}`)
                            else setError(l.saveFailed)
                          })
                        }}
                        className="mr-3 inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-blue disabled:opacity-50"
                      >
                        <AddressBook size={14} weight="bold" /> {t.crm.addToCrm}
                      </button>
                    )}
                    <button
                      type="button"
                      className="text-muted hover:text-danger"
                      disabled={pending}
                      title={l.delete}
                      aria-label={l.delete}
                      onClick={() => {
                        if (window.confirm(l.deleteConfirm.replace('{name}', r.name))) {
                          act(() => deleteLeadAction(r.id))
                        }
                      }}
                    >
                      <Trash size={16} weight="bold" />
                    </button>
                  </td>
                </tr>
                {open === r.id ? (
                  <tr className="border-t border-border bg-background/50">
                    <td colSpan={7} className="px-3 py-3">
                      <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                        <div>
                          <dt className="text-muted">{l.principalAddress}</dt>
                          <dd>
                            {[r.principal_address, r.principal_city, r.principal_zip].filter(Boolean).join(', ') || '—'}
                          </dd>
                        </div>
                        {r.mailing_address && r.mailing_address !== r.principal_address ? (
                          <div>
                            <dt className="text-muted">{l.mailingAddress}</dt>
                            <dd>{[r.mailing_address, r.mailing_city].filter(Boolean).join(', ')}</dd>
                          </div>
                        ) : null}
                        <div>
                          <dt className="text-muted">{l.filingType}</dt>
                          <dd>{r.filing_type ?? '—'}</dd>
                        </div>
                        <div>
                          <dt className="text-muted">{l.sourceFile}</dt>
                          <dd className="font-mono">{r.source_file}</dd>
                        </div>
                      </dl>
                      <label className="mt-3 block text-xs font-semibold text-foreground">
                        {l.notes}
                        <textarea
                          className={`${INPUT} mt-1 w-full`}
                          rows={3}
                          maxLength={4000}
                          defaultValue={r.notes ?? ''}
                          onBlur={(e) => {
                            if ((e.target.value.trim() || null) !== r.notes) {
                              act(() => updateLeadNotesAction(r.id, e.target.value))
                            }
                          }}
                        />
                      </label>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </table>
      </section>

      <KeywordsCard config={config} catalog={catalog} onRescan={() => run(rescanSunbizAction)} pending={pending} />

      {/* Sync history */}
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-2 text-sm font-semibold text-foreground">{l.history}</h2>
        {files.length === 0 ? (
          <p className="text-sm text-muted">{l.never}</p>
        ) : (
          <table className="w-full text-xs">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 font-medium">{l.histFile}</th>
                <th className="py-1 text-right font-medium">{l.histRecords}</th>
                <th className="py-1 text-right font-medium">{l.histMatched}</th>
                <th className="py-1 text-right font-medium">{l.histAdded}</th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => (
                <tr key={f.filename} className="border-t border-border">
                  <td className="py-1 font-mono">{f.filename}</td>
                  <td className="py-1 text-right font-mono">{f.records_count}</td>
                  <td className="py-1 text-right font-mono">{f.matched_count}</td>
                  <td className="py-1 text-right font-mono">{f.inserted_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

function KeywordsCard({
  config,
  catalog,
  onRescan,
  pending,
}: {
  config: SunbizConfig
  catalog: Array<{ label: string; core: boolean }>
  onRescan: () => void
  pending: boolean
}) {
  const { t } = useI18n()
  const l = t.sunbizLeads
  const router = useRouter()
  const [enabled, setEnabled] = useState<string[]>(config.enabledLabels)
  const [terms, setTerms] = useState<string[]>(config.customTerms)
  const [term, setTerm] = useState('')
  const [start, setStart] = useState(config.syncStartDate)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [saving, startSaving] = useTransition()

  function toggle(label: string) {
    setEnabled((e) => (e.includes(label) ? e.filter((x) => x !== label) : [...e, label]))
  }

  function save() {
    setMsg(null)
    startSaving(async () => {
      const r = await saveSunbizConfigAction({ enabledLabels: enabled, customTerms: terms, syncStartDate: start })
      setMsg(r.ok ? { ok: true, text: l.saved } : { ok: false, text: l.invalidConfig })
      if (r.ok) router.refresh()
    })
  }

  const group = (core: boolean) => (
    <div className="flex flex-wrap gap-2">
      {catalog
        .filter((k) => k.core === core)
        .map((k) => (
          <label key={k.label} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs">
            <input type="checkbox" checked={enabled.includes(k.label)} onChange={() => toggle(k.label)} />
            {k.label}
          </label>
        ))}
    </div>
  )

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4">
      <div>
        <h2 className="text-sm font-semibold text-foreground">{l.keywordsTitle}</h2>
        <p className="text-xs text-muted">{l.keywordsHelp}</p>
      </div>
      <div className="space-y-1">
        <p className="text-xs font-semibold text-foreground">{l.coreKeywords}</p>
        {group(true)}
      </div>
      <div className="space-y-1">
        <p className="text-xs font-semibold text-foreground">{l.broaderKeywords}</p>
        {group(false)}
      </div>
      <div className="space-y-1">
        <p className="text-xs font-semibold text-foreground">{l.customTerms}</p>
        <div className="flex flex-wrap gap-2">
          {terms.map((x) => (
            <span key={x} className="inline-flex items-center gap-1 rounded-full bg-background px-3 py-1 text-xs">
              {x}
              <button
                type="button"
                aria-label={l.removeTerm}
                onClick={() => setTerms((ts) => ts.filter((y) => y !== x))}
                className="text-muted hover:text-danger"
              >
                <X size={12} weight="bold" />
              </button>
            </span>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            className={INPUT}
            value={term}
            maxLength={60}
            placeholder={l.customTermPlaceholder}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                const v = term.trim()
                if (v.length >= 3 && !terms.includes(v.toLowerCase())) setTerms([...terms, v.toLowerCase()])
                setTerm('')
              }
            }}
          />
          <button
            type="button"
            className={BTN}
            onClick={() => {
              const v = term.trim()
              if (v.length >= 3 && !terms.includes(v.toLowerCase())) setTerms([...terms, v.toLowerCase()])
              setTerm('')
            }}
          >
            {l.addTerm}
          </button>
        </div>
      </div>
      <label className="block text-xs font-semibold text-foreground">
        {l.startDate}
        <input
          type="date"
          className={`${INPUT} ml-2`}
          min={SUNBIZ_MIN_START_DATE}
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
        <span className="mt-1 block font-normal text-muted">{l.startDateHelp}</span>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
          onClick={save}
          disabled={saving}
        >
          {l.saveKeywords}
        </button>
        <button
          type="button"
          className={BTN}
          disabled={pending || saving}
          onClick={() => {
            if (window.confirm(l.rescanConfirm)) onRescan()
          }}
        >
          {l.rescan}
        </button>
        {msg ? <span className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</span> : null}
      </div>
    </section>
  )
}
