'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle, UploadSimple, WarningCircle } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import type {
  CustomerMatch,
  DoubleRing,
  LayawayPreview,
  LayawaySyncFlag,
  LayawaySyncPreview,
  SalesImportReport,
  SalesImportSample,
} from '@/lib/imports/lightspeed-sales'

type ErrorCode = keyof ReturnType<typeof useI18n>['t']['salesImport']['errors']

/** The file, gzipped in the browser: a few years of sales stay far under the request size limit. */
async function gzip(file: File): Promise<Blob> {
  return new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).blob()
}

export default function SalesImportContent() {
  const { t } = useI18n()
  const ti = t.salesImport

  const [file, setFile] = useState<File | null>(null)
  const [skipDouble, setSkipDouble] = useState(true)
  const [report, setReport] = useState<SalesImportReport | null>(null)
  const [samples, setSamples] = useState<SalesImportSample[]>([])
  const [doubles, setDoubles] = useState<DoubleRing[]>([])
  const [layaways, setLayaways] = useState<LayawayPreview[]>([])
  const [syncRows, setSyncRows] = useState<LayawaySyncPreview[]>([])
  const [holdMoved, setHoldMoved] = useState(true)
  const [busy, setBusy] = useState<false | 'preview' | 'commit'>(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{
    inserted: number
    moved: number
    held: number
    synced: { payments: number; completed: number; cancelled: number }
    voided: number
  } | null>(null)

  function errorText(code: unknown, inserted?: number): string {
    const key = typeof code === 'string' && code in ti.errors ? (code as ErrorCode) : 'failed'
    return ti.errors[key].replace('{n}', String(inserted ?? 0))
  }

  async function run(mode: 'preview' | 'commit', skip = skipDouble) {
    if (!file) return
    setBusy(mode)
    setError(null)
    const fd = new FormData()
    fd.set('mode', mode)
    fd.set('skip_double', skip ? '1' : '0')
    fd.set('hold_moved', holdMoved ? '1' : '0')
    fd.set('file_name', file.name)
    if (typeof CompressionStream === 'function') {
      fd.set('encoding', 'gzip')
      fd.set('file', await gzip(file), `${file.name}.gz`)
    } else {
      fd.set('file', file)
    }
    try {
      const res = await fetch('/api/imports/sales', { method: 'POST', body: fd })
      const json = await res.json()
      if (!res.ok) {
        setError(errorText(json.error, json.inserted))
        if (mode === 'commit') setReport(null)
      } else if (mode === 'commit') {
        setDone({ inserted: json.inserted, moved: json.moved, held: json.held, synced: json.synced, voided: json.voided })
      } else {
        setReport(json.report)
        setSamples(json.samples)
        setDoubles(json.doubleRings)
        setLayaways(json.layawayPreview)
        setSyncRows(json.syncPreview)
      }
    } catch {
      setError(ti.errors.failed)
    }
    setBusy(false)
  }

  function reset() {
    setFile(null); setReport(null); setSamples([]); setDoubles([]); setLayaways([]); setSyncRows([])
    setError(null); setDone(null); setSkipDouble(true)
  }

  const previewed = report !== null && !done
  const outcomeLabel = (o: LayawaySyncPreview['outcome']): string =>
    o === 'completed' ? ti.oCompleted : o === 'cancelled' ? ti.oCancelled : o === 'updated' ? ti.oUpdated : ti.oFlagOnly
  const flagLabel = (fl: LayawaySyncFlag): string => ti.flags[fl]
  const matchLabel = (m: CustomerMatch): string =>
    m === 'linked' ? ti.matchLinked : m === 'matched' ? ti.matchMatched : m === 'ambiguous' ? ti.matchAmbiguous : ti.matchNew
  const waiting = report
    ? ([
        ['onAccount', ti.wOnAccount],
        ['parked', ti.wParked],
        ['onlineWaiting', ti.wOnline],
        ['otherOpen', ti.wOther],
      ] as const).filter(([k]) => report[k] > 0)
    : []

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <Link href="/settings/import" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeft size={14} weight="bold" />
          {ti.back}
        </Link>
        <h1 className="mt-2 font-display text-2xl font-bold text-foreground">{ti.title}</h1>
        <p className="text-sm text-muted">{ti.subtitle}</p>
      </div>

      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-sm font-semibold text-foreground">{ti.step1}</h2>
        <p className="mt-1 text-xs text-muted">{ti.howTo}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-background px-3 py-2 text-sm font-medium text-foreground hover:border-gold">
            <UploadSimple size={16} weight="bold" />
            {file ? file.name : ti.chooseFile}
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null)
                setReport(null); setDone(null); setError(null); setDoubles([])
              }}
            />
          </label>
          <button
            type="button"
            disabled={!file || busy !== false}
            onClick={() => run('preview')}
            className="rounded-xl bg-navy px-4 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-50"
          >
            {busy === 'preview' ? ti.previewing : ti.preview}
          </button>
        </div>
      </section>

      {error ? (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          <WarningCircle size={18} weight="bold" className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {done ? (
        <div className="rounded-xl border border-success/30 bg-success/5 p-5 text-center">
          <CheckCircle size={32} weight="fill" className="mx-auto text-success" />
          <p className="mt-2 text-lg font-bold text-foreground">{ti.doneTitle}</p>
          <p className="text-sm text-muted">{ti.doneMsg.replace('{n}', done.inserted.toLocaleString())}</p>
          {done.moved > 0 ? (
            <p className="text-sm text-muted">{ti.doneMoved.replace('{n}', done.moved.toLocaleString())}</p>
          ) : null}
          {done.held > 0 ? (
            <p className="text-sm text-muted">{ti.doneHeld.replace('{n}', done.held.toLocaleString())}</p>
          ) : null}
          {done.synced.payments + done.synced.cancelled > 0 ? (
            <p className="text-sm text-muted">
              {ti.doneSynced
                .replace('{p}', done.synced.payments.toLocaleString())
                .replace('{c}', done.synced.completed.toLocaleString())
                .replace('{x}', done.synced.cancelled.toLocaleString())}
            </p>
          ) : null}
          {done.voided > 0 ? (
            <p className="text-sm text-muted">{ti.doneVoided.replace('{n}', done.voided.toLocaleString())}</p>
          ) : null}
          <div className="mt-4 flex justify-center gap-2">
            <Link href="/pos/sales" className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2">
              {ti.viewSales}
            </Link>
            {done.moved > 0 ? (
              <Link href="/pos/layaways" className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background">
                {ti.viewLayaways}
              </Link>
            ) : null}
            <button type="button" onClick={reset} className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:bg-background">
              {ti.importAnother}
            </button>
          </div>
        </div>
      ) : null}

      {previewed && report ? (
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-sm font-semibold text-foreground">{ti.step2}</h2>
          {report.firstDate && report.lastDate ? (
            <p className="mt-1 text-xs text-muted">
              {ti.range.replace('{n}', report.totalReceipts.toLocaleString()).replace('{from}', report.firstDate).replace('{to}', report.lastDate)}
            </p>
          ) : null}

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label={ti.rToImport} value={report.toImport.toLocaleString()} accent />
            <Stat label={ti.rCompleted} value={report.completed.toLocaleString()} />
            <Stat label={ti.rLayaways} value={report.layaways.toLocaleString()} />
            <Stat label={ti.rRefunds} value={report.refunds.toLocaleString()} />
            <Stat label={ti.rVoided} value={report.voided.toLocaleString()} />
            <Stat label={ti.rExisting} value={report.alreadyImported.toLocaleString()} />
            <Stat label={ti.rTotal} value={formatMoney(report.toImportTotal)} />
            <Stat label={ti.rTax} value={formatMoney(report.toImportTax)} />
          </div>

          <ul className="mt-3 space-y-1 text-xs text-muted">
            <li>{ti.noteLocked}</li>
            <li>{ti.noteDrawer}</li>
            <li>{ti.noteRerun}</li>
          </ul>

          {report.toVoid > 0 ? (
            <ul className="mt-2"><Warn text={ti.wToVoid.replace('{n}', String(report.toVoid))} /></ul>
          ) : null}

          {waiting.length > 0 ? (
            <div className="mt-3 rounded-xl border border-border bg-background/50 p-3">
              <p className="text-xs font-semibold text-foreground">{ti.waitingTitle}</p>
              <ul className="mt-1 space-y-0.5 text-xs text-muted">
                {waiting.map(([k, label]) => (
                  <li key={k}>{label.replace('{n}', String(report[k]))}</li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-muted">{ti.waitingNote}</p>
            </div>
          ) : null}

          {report.invalidRows > 0 ? (
            <ul className="mt-2"><Warn text={ti.wInvalid.replace('{n}', String(report.invalidRows))} /></ul>
          ) : null}

          {layaways.length > 0 ? (
            <div className="mt-4 rounded-xl border border-border bg-background/50 p-3">
              <p className="text-sm font-semibold text-foreground">{ti.layTitle.replace('{n}', String(report.layawaysToMove))}</p>
              <p className="mt-1 text-xs text-muted">{ti.layHelp}</p>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label={ti.lBalance} value={formatMoney(report.layawayBalance)} accent />
                <Stat label={ti.lMatched} value={report.customersMatched.toLocaleString()} />
                <Stat label={ti.lNew} value={(report.customersNew + report.customersAmbiguous).toLocaleString()} />
                <Stat label={ti.lPaidUp} value={report.layawaysPaidUp.toLocaleString()} />
              </div>
              {report.customersAmbiguous > 0 ? (
                <ul className="mt-2"><Warn text={ti.wAmbiguous.replace('{n}', String(report.customersAmbiguous))} /></ul>
              ) : null}
              <div className="mt-2 max-h-96 overflow-auto rounded-xl border border-border bg-card">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-border bg-background text-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">{ti.cReceipt}</th>
                      <th className="px-3 py-2 font-medium">{ti.cOpened}</th>
                      <th className="px-3 py-2 font-medium">{ti.cCustomer}</th>
                      <th className="px-3 py-2 text-right font-medium">{ti.cTotal}</th>
                      <th className="px-3 py-2 text-right font-medium">{ti.cPaid}</th>
                      <th className="px-3 py-2 text-right font-medium">{ti.cBalance}</th>
                      <th className="px-3 py-2 font-medium">{ti.cFinalDue}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {layaways.map((l) => (
                      <tr key={`${l.sale_number}-${l.opened}`} className="border-b border-border last:border-0">
                        <td className="px-3 py-1.5 font-mono text-foreground">{l.sale_number}</td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-muted">{l.opened}</td>
                        <td className="px-3 py-1.5 text-foreground">
                          {l.customer}
                          <span className={`ml-1 ${l.match === 'ambiguous' ? 'text-warning' : 'text-muted'}`}>· {matchLabel(l.match)}</span>
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono text-foreground">{formatMoney(l.total)}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-muted">{formatMoney(l.paid)}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-foreground">{formatMoney(l.balance)}</td>
                        <td className="whitespace-nowrap px-3 py-1.5 text-muted">{l.final_due ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="mt-2"><Warn text={ti.layWarn} /></ul>
              <label className="mt-2 inline-flex items-center gap-2 text-sm text-foreground">
                <input type="checkbox" checked={holdMoved} onChange={(e) => setHoldMoved(e.target.checked)} />
                {ti.holdMoved}
              </label>
            </div>
          ) : null}

          {syncRows.length > 0 ? (
            <div className="mt-4 rounded-xl border border-border bg-background/50 p-3">
              <p className="text-sm font-semibold text-foreground">{ti.syncTitle.replace('{n}', String(syncRows.length))}</p>
              <p className="mt-1 text-xs text-muted">{ti.syncHelp}</p>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label={ti.sPayments} value={report.syncPayments.toLocaleString()} accent />
                <Stat label={ti.sAmount} value={formatMoney(report.syncAmount)} />
                <Stat label={ti.sCompleted} value={report.syncCompleted.toLocaleString()} />
                <Stat label={ti.sCancelled} value={report.syncCancelled.toLocaleString()} />
              </div>
              <div className="mt-2 max-h-80 overflow-auto rounded-xl border border-border bg-card">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 border-b border-border bg-background text-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">{ti.cReceipt}</th>
                      <th className="px-3 py-2 font-medium">{ti.cCustomer}</th>
                      <th className="px-3 py-2 text-right font-medium">{ti.cNewPayments}</th>
                      <th className="px-3 py-2 font-medium">{ti.cOutcome}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {syncRows.map((r) => (
                      <tr key={r.sale_number} className="border-b border-border last:border-0 align-top">
                        <td className="px-3 py-1.5 font-mono text-foreground">{r.sale_number}</td>
                        <td className="px-3 py-1.5 text-foreground">{r.customer}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-foreground">
                          {r.new_payments > 0 ? `${r.new_payments} · ${formatMoney(r.amount)}` : '—'}
                        </td>
                        <td className="px-3 py-1.5">
                          <span className={r.outcome === 'cancelled' ? 'text-danger' : r.outcome === 'completed' ? 'text-success' : 'text-muted'}>
                            {outcomeLabel(r.outcome)}
                          </span>
                          {r.flags.map((fl) => (
                            <span key={fl} className="block text-warning">{flagLabel(fl)}</span>
                          ))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {doubles.length > 0 ? (
            <div className="mt-4 rounded-xl border border-warning/40 bg-warning/5 p-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <WarningCircle size={16} weight="bold" className="text-warning" />
                {ti.doubleTitle.replace('{n}', String(report.doubleRung))}
              </p>
              <p className="mt-1 text-xs text-muted">{ti.doubleHelp}</p>
              <div className="mt-2 overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-background text-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">{ti.cReceipt}</th>
                      <th className="px-3 py-2 font-medium">{ti.cDate}</th>
                      <th className="px-3 py-2 text-right font-medium">{ti.cTotal}</th>
                      <th className="px-3 py-2 font-medium">{ti.cMatch}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doubles.map((d) => (
                      <tr key={`${d.sale_number}-${d.date}`} className="border-b border-border last:border-0">
                        <td className="px-3 py-1.5 font-mono text-foreground">{d.sale_number}</td>
                        <td className="px-3 py-1.5 text-muted">{d.date}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-foreground">{formatMoney(d.total)}</td>
                        <td className="px-3 py-1.5 font-mono">
                          <Link href={`/pos/sales/${d.match_id}`} target="_blank" className="text-blue hover:underline">
                            {d.match_sale_number}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <label className="mt-2 inline-flex items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={skipDouble}
                  disabled={busy !== false}
                  onChange={(e) => { setSkipDouble(e.target.checked); void run('preview', e.target.checked) }}
                />
                {ti.doubleSkip}
              </label>
            </div>
          ) : null}

          {samples.length > 0 ? (
            <div className="mt-4 overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-background text-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">{ti.cReceipt}</th>
                    <th className="px-3 py-2 font-medium">{ti.cDate}</th>
                    <th className="px-3 py-2 font-medium">{ti.cCustomer}</th>
                    <th className="px-3 py-2 font-medium">{ti.cItems}</th>
                    <th className="px-3 py-2 font-medium">{ti.cTenders}</th>
                    <th className="px-3 py-2 text-right font-medium">{ti.cTotal}</th>
                  </tr>
                </thead>
                <tbody>
                  {samples.map((s) => (
                    <tr key={`${s.sale_number}-${s.date}`} className="border-b border-border last:border-0">
                      <td className="px-3 py-1.5 font-mono text-foreground">
                        {s.sale_number}
                        {s.status === 'voided' ? <span className="ml-1 font-sans text-danger">· {ti.statusVoided}</span> : null}
                        {s.kind === 'layaway' ? <span className="ml-1 font-sans text-muted">· {ti.kindLayaway}</span> : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-muted">{s.date}</td>
                      <td className="px-3 py-1.5 text-muted">{s.customer ?? '—'}</td>
                      <td className="px-3 py-1.5 text-foreground">{s.description}</td>
                      <td className="px-3 py-1.5 text-muted">{s.tenders || '—'}</td>
                      <td className="px-3 py-1.5 text-right font-mono text-foreground">{formatMoney(s.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <button
            type="button"
            disabled={report.toImport + report.layawaysToMove + report.syncLayaways + report.toVoid === 0 || busy !== false}
            onClick={() => run('commit')}
            className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-gold-2 to-gold text-base font-extrabold text-[#3a2600] shadow-md transition-all hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CheckCircle size={18} weight="bold" />
            {busy === 'commit'
              ? ti.importing
              : report.toImport > 0 && report.layawaysToMove > 0
                ? ti.importBothBtn.replace('{n}', report.toImport.toLocaleString()).replace('{m}', report.layawaysToMove.toLocaleString())
                : report.toImport > 0
                  ? ti.importBtn.replace('{n}', report.toImport.toLocaleString())
                  : report.layawaysToMove > 0
                    ? ti.moveBtn.replace('{n}', report.layawaysToMove.toLocaleString())
                    : report.syncLayaways > 0
                      ? ti.syncBtn.replace('{n}', report.syncLayaways.toLocaleString())
                      : ti.voidBtn.replace('{n}', report.toVoid.toLocaleString())}
          </button>
          {busy === 'commit' ? <p className="mt-2 text-center text-xs text-muted">{ti.importingHelp}</p> : null}
        </section>
      ) : null}
    </div>
  )
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-background/50 px-3 py-2.5">
      <div className={`font-mono text-xl font-extrabold tabular-nums ${accent ? 'text-gold' : 'text-foreground'}`}>
        {value}
      </div>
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
