'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle, FileXls, Printer, UploadSimple, WarningCircle } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { formatTicketNumber } from '@/lib/pawn/ticket-number'
import { XPAWN_TICKET_KEY_COLUMN, type XpawnFileKind, type XpawnSheet } from '@/lib/imports/xpawn-files'
import {
  XPAWN_CHUNK_TICKETS,
  type XpawnFlag,
  type XpawnImportError,
  type XpawnPlan,
  type XpawnResult,
  type XpawnStatus,
} from '@/lib/imports/xpawn-plan'
import type { XpawnReadReply } from './xpawn-read.worker'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

const KINDS: XpawnFileKind[] = ['tickets', 'items', 'payments']

type FileState =
  | { state: 'reading'; name: string }
  | { state: 'ok'; name: string; rows: number }
  | { state: 'error'; name: string; text: string }

type Step = 'files' | 'checking' | 'preview' | 'importing' | 'done'

/** One file, read in its own worker (closed after it answers). */
function readInWorker(file: File): Promise<XpawnReadReply> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./xpawn-read.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<XpawnReadReply>) => {
      worker.terminate()
      resolve(e.data)
    }
    worker.onerror = () => {
      worker.terminate()
      resolve({ ok: false, error: 'unreadable' })
    }
    worker.postMessage(file)
  })
}

async function gzipJson(value: unknown): Promise<Blob> {
  const blob = new Blob([JSON.stringify(value)], { type: 'application/json' })
  return new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob()
}

class ImportFailure extends Error {
  constructor(public code: XpawnImportError, public detail: string | null) {
    super(code)
  }
}

async function call<T>(fields: Record<string, string | Blob>): Promise<T> {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.set(k, v)
  let res: Response
  try {
    res = await fetch('/api/imports/xpawn-loans', { method: 'POST', body: fd })
  } catch {
    throw new ImportFailure('failed', null)
  }
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new ImportFailure((json.error as XpawnImportError) ?? 'failed', json.detail ?? null)
  return json as T
}

export type XpawnLastRun = { id: string; finishedAt: string; ok: boolean }

export default function XpawnLoansImportContent({ lastRun }: { lastRun: XpawnLastRun | null }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const ti = t.xpawnImport

  const sheets = useRef<Partial<Record<XpawnFileKind, XpawnSheet>>>({})
  const [files, setFiles] = useState<Partial<Record<XpawnFileKind, FileState>>>({})
  const [unknown, setUnknown] = useState<string[]>([])
  const [reading, setReading] = useState(false)
  const [step, setStep] = useState<Step>('files')
  const [progress, setProgress] = useState<{ label: string; done: number; total: number } | null>(null)
  const [runId, setRunId] = useState<string | null>(null)
  const [plan, setPlan] = useState<XpawnPlan | null>(null)
  const [leaveOut, setLeaveOut] = useState(false)
  const [result, setResult] = useState<XpawnResult | null>(null)
  const [error, setError] = useState<{ text: string; detail: string | null } | null>(null)

  const allRead = KINDS.every((k) => files[k]?.state === 'ok')

  function fail(e: unknown) {
    const code = e instanceof ImportFailure ? e.code : 'failed'
    const detail = e instanceof ImportFailure ? e.detail : null
    setError({ text: ti.errors[code] ?? ti.errors.failed, detail })
    setProgress(null)
  }

  async function pickFiles(list: FileList | null) {
    if (!list || list.length === 0) return
    setReading(true)
    setError(null)
    setUnknown([])
    setPlan(null)
    setStep('files')
    const unknownNames: string[] = []
    // One at a time: each export takes up to ~1 GB while it is read.
    for (const file of Array.from(list)) {
      const guess: XpawnFileKind | null = /ticket/i.test(file.name) ? 'tickets' : /payment/i.test(file.name) ? 'payments' : /item/i.test(file.name) ? 'items' : null
      if (guess) setFiles((f) => ({ ...f, [guess]: { state: 'reading', name: file.name } }))
      const reply = await readInWorker(file)
      if (reply.ok) {
        sheets.current[reply.kind] = reply.sheet
        setFiles((f) => ({ ...f, [reply.kind]: { state: 'ok', name: file.name, rows: reply.sheet.rows.length } }))
        if (guess && guess !== reply.kind) setFiles((f) => (f[guess]?.state === 'reading' ? { ...f, [guess]: undefined } : f))
      } else if (reply.error === 'missing_columns') {
        delete sheets.current[reply.kind]
        setFiles((f) => ({
          ...f,
          [reply.kind]: { state: 'error', name: file.name, text: ti.fileMissing.replace('{cols}', reply.missing.join(', ')) },
        }))
      } else {
        if (guess) setFiles((f) => ({ ...f, [guess]: undefined }))
        unknownNames.push(file.name)
      }
    }
    setUnknown(unknownNames)
    setReading(false)
  }

  /** Upload whole tickets, plan, and test-run every batch (rolled back). */
  async function check() {
    const s = sheets.current
    if (!s.tickets || !s.payments || !s.items) return
    setStep('checking')
    setError(null)
    setPlan(null)
    setResult(null)
    try {
      const keyCol = (k: XpawnFileKind) => s[k]!.header.indexOf(XPAWN_TICKET_KEY_COLUMN[k])
      const byTicket = (k: 'payments' | 'items') => {
        const m = new Map<number, unknown[][]>()
        const col = keyCol(k)
        for (const r of s[k]!.rows) {
          const key = Number(r[col])
          const list = m.get(key)
          if (list) list.push(r)
          else m.set(key, [r])
        }
        return m
      }
      const pays = byTicket('payments')
      const items = byTicket('items')
      const tCol = keyCol('tickets')
      const tickets = s.tickets.rows.slice().sort((a, b) => Number(a[tCol]) - Number(b[tCol]))
      const ticketKeys = new Set(tickets.map((r) => Number(r[tCol])))
      const orphans = (m: Map<number, unknown[][]>) =>
        [...m.entries()].reduce((n, [k, rows]) => n + (ticketKeys.has(k) ? 0 : rows.length), 0)

      const { runId: id } = await call<{ runId: string }>({
        action: 'start',
        source: JSON.stringify({
          files: KINDS.map((k) => files[k]?.name ?? k),
          tickets: tickets.length,
          payments: s.payments.rows.length,
          items: s.items.rows.length,
          orphan_payments: orphans(pays),
          orphan_items: orphans(items),
        }),
      })
      setRunId(id)

      const chunks = Math.ceil(tickets.length / XPAWN_CHUNK_TICKETS)
      for (let c = 0; c < chunks; c++) {
        setProgress({ label: ti.pUploading, done: c, total: chunks })
        const part = tickets.slice(c * XPAWN_CHUNK_TICKETS, (c + 1) * XPAWN_CHUNK_TICKETS)
        const rowsOf = (m: Map<number, unknown[][]>) => part.flatMap((r) => m.get(Number(r[tCol])) ?? [])
        const chunk = await gzipJson({
          tickets: { header: s.tickets.header, rows: part },
          payments: { header: s.payments.header, rows: rowsOf(pays) },
          items: { header: s.items.header, rows: rowsOf(items) },
        })
        await call({ action: 'stage', run_id: id, chunk })
      }

      setProgress({ label: ti.pPlanning, done: 0, total: 1 })
      const p = await call<XpawnPlan>({ action: 'plan', run_id: id })

      for (let b = 0; b < p.batches.length; b++) {
        setProgress({ label: ti.pTesting, done: b, total: p.batches.length })
        const [from, to] = p.batches[b]
        await call({ action: 'apply', run_id: id, from: String(from), to: String(to), dry: '1' })
      }
      setPlan(p)
      setLeaveOut(false)
      setProgress(null)
      setStep('preview')
    } catch (e) {
      fail(e)
      setStep('files')
    }
  }

  async function runImport() {
    if (!plan || !runId) return
    setStep('importing')
    setError(null)
    try {
      for (let b = 0; b < plan.batches.length; b++) {
        setProgress({ label: ti.pImporting, done: b, total: plan.batches.length })
        const [from, to] = plan.batches[b]
        await call({ action: 'apply', run_id: runId, from: String(from), to: String(to), dry: '0', leave_out: leaveOut ? '1' : '0' })
      }
      setProgress({ label: ti.pChecking, done: 0, total: 1 })
      const r = await call<XpawnResult>({ action: 'finish', run_id: runId, leave_out: leaveOut ? '1' : '0' })
      setResult(r)
      setProgress(null)
      setStep('done')
    } catch (e) {
      // Every batch that finished stays; running the import again picks up the rest.
      fail(e)
      setStep('preview')
    }
  }

  function reset() {
    sheets.current = {}
    setFiles({}); setUnknown([]); setPlan(null); setResult(null); setRunId(null)
    setError(null); setProgress(null); setStep('files'); setLeaveOut(false)
  }

  const statusWords: Record<XpawnStatus, string> = {
    active: t.pawn.statusActive,
    extended: t.pawn.statusExtended,
    partial_paid: t.pawn.statusPartialPaid,
    redeemed: t.pawn.statusRedeemed,
    forfeited: t.pawn.statusForfeited,
    voided: t.pawn.statusVoided,
  }
  const statusText = (s: XpawnStatus): string => statusWords[s] ?? s
  const flagText = (f: XpawnFlag): string => ti.flags[f]
  const busy = reading || step === 'checking' || step === 'importing'
  const blockedByMissing = !!plan && plan.missing.tickets > 0 && !leaveOut

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <Link href="/settings/import" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeft size={14} weight="bold" />
          {t.importHub.back}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{ti.title}</h1>
        <p className="text-sm text-muted">{ti.subtitle}</p>
        {lastRun && step !== 'done' ? (
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
            {lastRun.ok ? <CheckCircle size={16} weight="fill" className="text-success" /> : <WarningCircle size={16} weight="fill" className="text-warning" />}
            {ti.lastImport.replace('{date}', shortDateTime(lastRun.finishedAt, timeZone))}
            <a
              href={`/api/imports/xpawn-loans/report?run=${lastRun.id}`}
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 text-blue hover:underline"
            >
              <Printer size={14} weight="bold" />
              {ti.printReport}
            </a>
          </p>
        ) : null}
      </div>

      {/* Step 1 — the three files */}
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold text-foreground">{ti.step1}</h2>
        <p className="mt-1 text-xs text-muted">{ti.howTo}</p>
        <p className="mt-1 text-xs text-muted">
          {ti.customersFirst}{' '}
          <Link href="/settings/import/customers" className="text-blue hover:underline">{ti.customersLink}</Link>
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className={`inline-flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium text-foreground ${busy ? 'opacity-50' : 'cursor-pointer hover:border-gold'}`}>
            <UploadSimple size={16} weight="bold" />
            {ti.chooseFiles}
            <input
              type="file"
              multiple
              accept=".xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              disabled={busy}
              onChange={(e) => { void pickFiles(e.target.files); e.target.value = '' }}
            />
          </label>
          <button
            type="button"
            disabled={!allRead || busy}
            onClick={() => void check()}
            className="rounded-xl bg-navy px-4 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            {step === 'checking' ? ti.checking : ti.check}
          </button>
        </div>

        <ul className="mt-3 grid gap-2 sm:grid-cols-3">
          {KINDS.map((k) => {
            const f = files[k]
            return (
              <li key={k} className="flex items-start gap-2 rounded-xl border border-border bg-background/50 px-3 py-2 text-sm">
                <FileXls size={18} className={f?.state === 'ok' ? 'mt-0.5 text-success' : f?.state === 'error' ? 'mt-0.5 text-danger' : 'mt-0.5 text-muted'} />
                <span className="min-w-0">
                  <span className="block font-semibold text-foreground">{ti.kinds[k]}</span>
                  <span className="block truncate text-xs text-muted">
                    {!f ? ti.notChosen
                      : f.state === 'reading' ? ti.reading
                        : f.state === 'ok' ? ti.rowsRead.replace('{n}', f.rows.toLocaleString()).replace('{file}', f.name)
                          : f.text}
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
        {unknown.length > 0 ? (
          <ul className="mt-2"><Warn text={ti.unknownFiles.replace('{files}', unknown.join(', '))} /></ul>
        ) : null}
        {progress ? <Progress label={progress.label} done={progress.done} total={progress.total} /> : null}
      </section>

      {error ? (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          <WarningCircle size={18} weight="bold" className="mt-0.5 shrink-0" />
          <span>
            {error.text}
            {error.detail ? <span className="mt-1 block font-mono text-xs text-danger/80">{error.detail}</span> : null}
          </span>
        </div>
      ) : null}

      {/* Done */}
      {step === 'done' && result ? (
        <div className={`rounded-xl border p-5 ${result.ok ? 'border-success/30 bg-success/5' : 'border-warning/40 bg-warning/5'}`}>
          <div className="text-center">
            {result.ok
              ? <CheckCircle size={32} weight="fill" className="mx-auto text-success" />
              : <WarningCircle size={32} weight="fill" className="mx-auto text-warning" />}
            <p className="mt-2 text-lg font-bold text-foreground">{result.ok ? ti.doneTitle : ti.doneMismatchTitle}</p>
            <p className="text-sm text-muted">{result.ok ? ti.doneMsg : ti.doneMismatchMsg}</p>
            {result.counter != null ? (
              <p className="mt-1 text-sm text-muted">{ti.doneCounter.replace('{n}', formatTicketNumber('loan_ticket', result.counter + 1))}</p>
            ) : null}
          </div>
          <CheckTable result={result} labels={ti} />
          <div className="mt-4 flex justify-center gap-2">
            <Link href="/pawn" className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2">
              {ti.viewPawns}
            </Link>
            {runId ? (
              <a
                href={`/api/imports/xpawn-loans/report?run=${runId}`}
                target="_blank"
                rel="noopener"
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background"
              >
                <Printer size={16} weight="bold" />
                {ti.printReport}
              </a>
            ) : null}
            <button type="button" onClick={reset} className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background">
              {ti.importAgain}
            </button>
          </div>
        </div>
      ) : null}

      {/* Step 2 — what the import will do */}
      {plan && (step === 'preview' || step === 'importing') ? (
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-sm font-semibold text-foreground">{ti.step2}</h2>
          {plan.new.first_issue && plan.new.last_issue ? (
            <p className="mt-1 text-xs text-muted">
              {ti.range.replace('{from}', plan.new.first_issue).replace('{to}', plan.new.last_issue)}
            </p>
          ) : null}

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label={ti.sNew} value={plan.new.loans.toLocaleString()} accent />
            <Stat label={ti.sOpen} value={`${plan.new.open_loans.toLocaleString()} · ${formatMoney(plan.new.open_principal)}`} />
            <Stat label={ti.sPayments} value={plan.new.events.toLocaleString()} />
            <Stat label={ti.sItems} value={plan.new.items.toLocaleString()} />
            <Stat label={ti.sLent} value={formatMoney(plan.new.principal)} />
            <Stat label={ti.sUpdated} value={plan.sync.loans.toLocaleString()} />
            <Stat label={ti.sSame} value={((plan.by_action.same ?? 0) + (plan.by_action.kept ?? 0)).toLocaleString()} />
            <Stat label={ti.sNextTicket} value={formatTicketNumber('loan_ticket', (plan.counter_after ?? 0) + 1)} />
          </div>

          {Object.keys(plan.new.by_status).length > 0 ? (
            <p className="mt-2 text-xs text-muted">
              {Object.entries(plan.new.by_status).map(([s, n]) => `${statusText(s as XpawnStatus)} ${n?.toLocaleString()}`).join(' · ')}
            </p>
          ) : null}

          <ul className="mt-3 space-y-1 text-xs text-muted">
            {plan.batches.length > 0 ? <li>{ti.noteTest.replace('{n}', String(plan.batches.length))}</li> : null}
            <li>{ti.noteNumbers}</li>
            <li>{ti.notePolice}</li>
            <li>{ti.noteRerun}</li>
          </ul>

          <ul className="mt-2 space-y-1">
            {(plan.skipped.buy ?? 0) > 0 ? <Warn text={ti.wBuys.replace('{n}', (plan.skipped.buy ?? 0).toLocaleString())} /> : null}
            {(plan.skipped.no_amount ?? 0) + (plan.skipped.bad_date ?? 0) > 0 ? (
              <Warn text={ti.wNoAmount.replace('{n}', ((plan.skipped.no_amount ?? 0) + (plan.skipped.bad_date ?? 0)).toLocaleString())
                .replace('{open}', plan.skipped_open.map((s) => s.ticket).join(', ') || '—')} />
            ) : null}
            {plan.rate_approximated > 0 ? <Warn text={ti.wRates.replace('{n}', String(plan.rate_approximated))} /> : null}
            {plan.new.renumbered > 0 ? <Warn text={ti.wRenumbered.replace('{n}', String(plan.new.renumbered))} /> : null}
            {plan.gone_from_files > 0 ? <Warn text={ti.wGone.replace('{n}', String(plan.gone_from_files))} /> : null}
            {(plan.source.orphan_payments ?? 0) + (plan.source.orphan_items ?? 0) > 0 ? (
              <Warn text={ti.wOrphans.replace('{p}', String(plan.source.orphan_payments ?? 0)).replace('{i}', String(plan.source.orphan_items ?? 0))} />
            ) : null}
          </ul>

          {plan.missing.tickets > 0 ? (
            <div className="mt-4 rounded-xl border border-warning/40 bg-warning/5 p-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <WarningCircle size={16} weight="bold" className="text-warning" />
                {ti.missingTitle.replace('{n}', plan.missing.tickets.toLocaleString()).replace('{c}', plan.missing.customers.toLocaleString())}
              </p>
              <p className="mt-1 text-xs text-muted">
                {ti.missingHelp}{' '}
                <Link href="/settings/import/customers" className="text-blue hover:underline">{ti.customersLink}</Link>
              </p>
              {plan.missing.open_tickets > 0 ? (
                <ul className="mt-1"><Warn text={ti.missingOpen.replace('{n}', String(plan.missing.open_tickets))} /></ul>
              ) : null}
              <div className="mt-2 max-h-56 overflow-auto rounded-xl border border-border bg-card">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-border bg-background text-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">{ti.cOldCustomer}</th>
                      <th className="px-3 py-2 text-right font-medium">{ti.cTickets}</th>
                      <th className="px-3 py-2 text-right font-medium">{ti.cOpen}</th>
                      <th className="px-3 py-2 font-medium">{ti.cLastTicket}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.missing.list.map((m) => (
                      <tr key={m.customer_key} className="border-b border-border last:border-0">
                        <td className="px-3 py-1.5 font-mono text-foreground">#{m.customer_key}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-foreground">{m.tickets}</td>
                        <td className={`px-3 py-1.5 text-right font-mono ${m.open > 0 ? 'text-warning' : 'text-muted'}`}>{m.open}</td>
                        <td className="px-3 py-1.5 text-muted">{m.last_issue}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <label className="mt-2 inline-flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" checked={leaveOut} disabled={busy} onChange={(e) => setLeaveOut(e.target.checked)} />
                {ti.leaveOut}
              </label>
            </div>
          ) : null}

          {plan.sync.loans > 0 ? (
            <div className="mt-4 rounded-xl border border-border bg-background/50 p-3">
              <p className="text-sm font-semibold text-foreground">{ti.syncTitle.replace('{n}', String(plan.sync.loans))}</p>
              <p className="mt-1 text-xs text-muted">
                {ti.syncHelp.replace('{e}', plan.sync.events.toLocaleString()).replace('{m}', formatMoney(plan.sync.money))}
              </p>
              <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-border bg-card">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-border bg-background text-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">{ti.cTicket}</th>
                      <th className="px-3 py-2 font-medium">{ti.cNow}</th>
                      <th className="px-3 py-2 font-medium">{ti.cAfter}</th>
                      <th className="px-3 py-2 font-medium">{ti.cDue}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.sync_rows.map((r) => (
                      <tr key={r.ticket} className="border-b border-border last:border-0">
                        <td className="px-3 py-1.5 font-mono text-foreground">{r.ticket}</td>
                        <td className="px-3 py-1.5 text-muted">{statusText(r.from)}</td>
                        <td className="px-3 py-1.5 text-foreground">{statusText(r.to)}</td>
                        <td className="px-3 py-1.5 text-muted">{r.due_date}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {plan.flag_count > 0 ? (
            <div className="mt-4 rounded-xl border border-warning/40 bg-warning/5 p-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <WarningCircle size={16} weight="bold" className="text-warning" />
                {ti.flagTitle.replace('{n}', String(plan.flag_count))}
              </p>
              <p className="mt-1 text-xs text-muted">{ti.flagHelp}</p>
              <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-border bg-card">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-border bg-background text-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">{ti.cTicket}</th>
                      <th className="px-3 py-2 font-medium">{ti.cInXpawn}</th>
                      <th className="px-3 py-2 font-medium">{ti.cInSolPawn}</th>
                      <th className="px-3 py-2 font-medium">{ti.cWhy}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.flags.map((r) => (
                      <tr key={r.ticket} className="border-b border-border align-top last:border-0">
                        <td className="px-3 py-1.5 font-mono text-foreground">{r.ticket}</td>
                        <td className="px-3 py-1.5 text-foreground">{statusText(r.xpawn)}</td>
                        <td className="px-3 py-1.5 text-foreground">{statusText(r.sol_pawn)}</td>
                        <td className="px-3 py-1.5 text-warning">{r.flags.map(flagText).join(' · ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {plan.batches.length === 0 ? (
            <p className="mt-4 rounded-xl border border-border bg-background/50 px-4 py-3 text-center text-sm text-muted">{ti.nothingToDo}</p>
          ) : (
            <>
              <button
                type="button"
                disabled={busy || blockedByMissing}
                onClick={() => void runImport()}
                className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-gold-2 to-gold text-base font-extrabold text-[#3a2600] shadow-md transition-all hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CheckCircle size={18} weight="bold" />
                {step === 'importing'
                  ? ti.importing
                  : ti.importBtn.replace('{n}', plan.new.loans.toLocaleString()).replace('{u}', plan.sync.loans.toLocaleString())}
              </button>
              {blockedByMissing ? <p className="mt-2 text-center text-xs text-warning">{ti.blockedMissing}</p> : null}
              {step === 'importing' && progress ? <Progress label={progress.label} done={progress.done} total={progress.total} /> : null}
            </>
          )}
        </section>
      ) : null}
    </div>
  )
}

function CheckTable({ result, labels }: { result: XpawnResult; labels: ReturnType<typeof useI18n>['t']['xpawnImport'] }) {
  const rows: Array<[string, keyof XpawnResult['expected'], boolean]> = [
    [labels.kLoans, 'loans', false],
    [labels.kOpen, 'open_loans', false],
    [labels.kItems, 'items', false],
    [labels.kEvents, 'events', false],
    [labels.kPrincipal, 'principal', true],
    [labels.kPrincipalPaid, 'principal_paid', true],
    [labels.kInterestPaid, 'interest_paid', true],
    [labels.kFeesPaid, 'fees_paid', true],
  ]
  return (
    <div className="mx-auto mt-4 max-w-xl overflow-hidden rounded-xl border border-border bg-card">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-border bg-background text-muted">
          <tr>
            <th className="px-3 py-2 font-medium">{labels.kWhat}</th>
            <th className="px-3 py-2 text-right font-medium">{labels.kFiles}</th>
            <th className="px-3 py-2 text-right font-medium">{labels.kSolPawn}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, key, money]) => {
            const a = result.expected[key]
            const b = result.actual[key]
            const fmt = (n: number) => (money ? formatMoney(n) : Number(n).toLocaleString())
            return (
              <tr key={key} className="border-b border-border last:border-0">
                <td className="px-3 py-1.5 text-foreground">{label}</td>
                <td className="px-3 py-1.5 text-right font-mono text-foreground">{fmt(a)}</td>
                <td className={`px-3 py-1.5 text-right font-mono ${Number(a) === Number(b) ? 'text-success' : 'text-danger'}`}>{fmt(b)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Progress({ label, done, total }: { label: string; done: number; total: number }) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0
  return (
    <div className="mt-3" aria-live="polite">
      <div className="flex justify-between text-xs text-muted">
        <span>{label}</span>
        <span className="font-mono">{total > 1 ? `${done} / ${total}` : ''}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-border">
        <div className="h-full rounded-full bg-gold transition-[width]" style={{ width: `${Math.max(pct, 3)}%` }} />
      </div>
    </div>
  )
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-background/50 px-3 py-2.5">
      <div className={`font-mono text-xl font-extrabold tabular-nums ${accent ? 'text-gold' : 'text-foreground'}`}>{value}</div>
      <div className="mt-0.5 text-[11px] font-medium text-muted">{label}</div>
    </div>
  )
}

function Warn({ text }: { text: string }) {
  return (
    <li className="flex items-start gap-2 text-xs text-warning">
      <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />
      {text}
    </li>
  )
}
