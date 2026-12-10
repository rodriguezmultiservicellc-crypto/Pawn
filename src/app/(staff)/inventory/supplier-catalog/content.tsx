'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowSquareOut, MagnifyingGlass, UploadSimple } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import {
  IMPORT_BATCH,
  SUPPLIER_FIELDS,
  guessMapping,
  keepMapping,
  type SupplierField,
  type SupplierMapping,
} from '@/lib/supplier-catalog/fields'
import type { SupplierConnectionView } from '@/lib/supplier-catalog/server'
import type { SupplierFileReply } from './read-file.worker'
import {
  finishImportAction,
  loadBatchAction,
  addCatalogItemToInventoryAction,
  fillFromQualityGoldAction,
  saveCatalogItemAction,
  saveConnectionAction,
  searchCatalogAction,
  startImportAction,
  type CatalogHit,
  type CatalogItemDraft,
} from './actions'

type Vendor = { id: string; name: string }

export default function SupplierCatalog({ connections, vendors }: { connections: SupplierConnectionView[]; vendors: Vendor[] }) {
  const { t } = useI18n()
  const ts = t.supplierCatalog
  const [activeId, setActiveId] = useState(connections[0]?.id ?? null)
  const [adding, setAdding] = useState(connections.length === 0)
  // A saved item opened again in Add one item (Eddy, 2026-12-09: "I can't edit the cost").
  const [editing, setEditing] = useState<{ draft: CatalogItemDraft; seq: number } | null>(null)
  const active = connections.find((c) => c.id === activeId) ?? connections[0] ?? null

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{ts.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">{ts.intro}</p>
        </div>
        {connections.length > 0 && !adding ? (
          <button type="button" className={OUTLINE_BTN} onClick={() => setAdding(true)}>
            {ts.connection.connect}
          </button>
        ) : null}
      </header>

      {connections.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {connections.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveId(c.id)}
              className={`rounded-xl border px-3 py-2 text-sm font-semibold ${c.id === active?.id ? 'border-blue bg-blue/10 text-blue' : 'border-border bg-card text-foreground'}`}
            >
              {c.vendorName || ts.suppliers[c.supplier]}
            </button>
          ))}
        </div>
      ) : null}

      {adding ? (
        <ConnectionForm
          vendors={vendors}
          connection={null}
          onDone={(id) => {
            setAdding(false)
            if (id) setActiveId(id)
          }}
          canCancel={connections.length > 0}
        />
      ) : null}

      {!adding && !active ? <p className="text-sm text-text-secondary">{ts.connection.none}</p> : null}

      {active && !adding ? (
        <>
          <ConnectionCard key={`c-${active.id}`} connection={active} vendors={vendors} />
          <AddItem key={`a-${active.id}-${editing?.seq ?? 0}`} connection={active} initial={editing?.draft} />
          <Lookup
            key={`l-${active.id}`}
            connection={active}
            onEdit={(draft) => {
              setEditing((e) => ({ draft, seq: (e?.seq ?? 0) + 1 }))
              window.scrollTo({ top: 0, behavior: 'smooth' })
            }}
          />
          <ImportCard key={`i-${active.id}`} connection={active} />
          <History connection={active} />
        </>
      ) : null}
    </div>
  )
}

// ── Connection ─────────────────────────────────────────────────────────────

function ConnectionCard({ connection: c, vendors }: { connection: SupplierConnectionView; vendors: Vendor[] }) {
  const { t } = useI18n()
  const tc = t.supplierCatalog.connection
  const timeZone = useShopTimeZone()
  const [editing, setEditing] = useState(false)
  if (editing) return <ConnectionForm vendors={vendors} connection={c} onDone={() => setEditing(false)} canCancel />
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className={LABEL}>{tc.title}</div>
          <div className="text-lg font-semibold text-foreground">
            {t.supplierCatalog.suppliers[c.supplier]} · {c.vendorName}
          </div>
          <div className="text-sm text-text-secondary">
            {tc.account}: <span className="font-mono">{c.accountNumber ?? '—'}</span> · {tc.markup}: <span className="font-mono">{c.markupPct}%</span>
          </div>
        </div>
        <button type="button" className={OUTLINE_BTN} onClick={() => setEditing(true)}>
          {tc.edit}
        </button>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={tc.items} value={c.counts.total.toLocaleString()} />
        <Stat label={tc.inStock} value={c.counts.in_stock.toLocaleString()} />
        <Stat label={tc.discontinued} value={c.counts.discontinued.toLocaleString()} />
        <Stat label={tc.lastImport} value={c.lastImportAt ? shortDateTime(c.lastImportAt, timeZone) : tc.never} />
      </dl>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className={LABEL}>{label}</dt>
      <dd className="font-mono text-base font-semibold text-foreground">{value}</dd>
    </div>
  )
}

function ConnectionForm({
  vendors,
  connection,
  onDone,
  canCancel,
}: {
  vendors: Vendor[]
  connection: SupplierConnectionView | null
  onDone: (id: string | null) => void
  canCancel: boolean
}) {
  const { t } = useI18n()
  const tc = t.supplierCatalog.connection
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [supplier, setSupplier] = useState<'quality_gold' | 'other'>(connection?.supplier ?? 'quality_gold')
  const [vendorId, setVendorId] = useState(connection?.vendorId ?? (vendors.find((v) => /quality\s*gold/i.test(v.name))?.id ?? ''))
  const [newVendor, setNewVendor] = useState(vendors.some((v) => /quality\s*gold/i.test(v.name)) ? '' : 'Quality Gold')
  const [account, setAccount] = useState(connection?.accountNumber ?? '')
  const [markup, setMarkup] = useState(String(connection?.markupPct ?? 100))
  const [notes, setNotes] = useState(connection?.notes ?? '')
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    setError(null)
    startTransition(async () => {
      const res = await saveConnectionAction({
        id: connection?.id ?? null,
        supplier,
        vendorId: connection ? connection.vendorId : vendorId || null,
        newVendorName: vendorId ? '' : newVendor,
        accountNumber: account,
        markupPct: markup,
        notes,
      })
      if (!res.ok) {
        setError(tc.errors[res.error])
        return
      }
      router.refresh()
      onDone(res.id)
    })
  }

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className={LABEL}>{connection ? tc.edit : tc.connect}</div>
      {error ? <p className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{error}</p> : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold text-foreground">
          {tc.supplier}
          <select className={`${INPUT} mt-1`} value={supplier} onChange={(e) => setSupplier(e.target.value as 'quality_gold' | 'other')}>
            <option value="quality_gold">{t.supplierCatalog.suppliers.quality_gold}</option>
            <option value="other">{t.supplierCatalog.suppliers.other}</option>
          </select>
        </label>
        <label className="text-sm font-semibold text-foreground">
          {tc.vendor}
          <select
            className={`${INPUT} mt-1`}
            value={connection ? connection.vendorId : vendorId}
            disabled={!!connection}
            onChange={(e) => setVendorId(e.target.value)}
          >
            <option value="">{tc.newVendor}</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs font-normal text-text-secondary">{tc.vendorHelp}</span>
        </label>
        {!connection && !vendorId ? (
          <label className="text-sm font-semibold text-foreground">
            {tc.newVendorName}
            <input className={`${INPUT} mt-1`} value={newVendor} maxLength={120} onChange={(e) => setNewVendor(e.target.value)} />
          </label>
        ) : null}
        <label className="text-sm font-semibold text-foreground">
          {tc.account}
          <input className={`${INPUT} mt-1 font-mono`} value={account} maxLength={60} onChange={(e) => setAccount(e.target.value)} />
        </label>
        <label className="text-sm font-semibold text-foreground">
          {tc.markup}
          <input className={`${INPUT} mt-1 font-mono`} inputMode="decimal" value={markup} onChange={(e) => setMarkup(e.target.value)} />
          <span className="mt-1 block text-xs font-normal text-text-secondary">{tc.markupHelp}</span>
        </label>
        <label className="text-sm font-semibold text-foreground sm:col-span-2">
          {tc.notes}
          <textarea className={`${INPUT} mt-1 h-20`} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
        </label>
      </div>
      <div className="flex gap-2">
        <button type="button" className={`${PRIMARY_BTN} h-11`} disabled={pending} onClick={submit}>
          {tc.save}
        </button>
        {canCancel ? (
          <button type="button" className={OUTLINE_BTN} disabled={pending} onClick={() => onDone(null)}>
            {tc.cancel}
          </button>
        ) : null}
      </div>
    </section>
  )
}

// ── Import ─────────────────────────────────────────────────────────────────

type FileData = { name: string; headers: string[]; rows: string[][] }

function readFile(file: File): Promise<SupplierFileReply> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./read-file.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<SupplierFileReply>) => {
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

type Progress = { done: number; total: number }
type Totals = { inserted: number; updated: number; rejected: number }

function ImportCard({ connection }: { connection: SupplierConnectionView }) {
  const { t } = useI18n()
  const ti = t.supplierCatalog.import
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<FileData | null>(null)
  const [mapping, setMapping] = useState<SupplierMapping>({})
  const [kind, setKind] = useState<'full' | 'update'>('full')
  const [reading, setReading] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  const pick = async (f: File | undefined) => {
    if (!f) return
    setMessage(null)
    setFile(null)
    setReading(true)
    const reply = await readFile(f)
    setReading(false)
    if (!reply.ok) {
      setMessage({ tone: 'error', text: reply.error === 'empty' ? ti.empty : ti.unreadable })
      return
    }
    // The saved mapping first, then a guess for what it does not cover.
    const saved = keepMapping(connection.columnMap, reply.headers)
    const guessed = guessMapping(reply.headers.filter((h) => !Object.values(saved).includes(h)))
    setMapping({ ...guessed, ...saved })
    setFile({ name: f.name, headers: reply.headers, rows: reply.rows })
  }

  const run = async () => {
    if (!file) return
    setMessage(null)
    const start = await startImportAction({ connectionId: connection.id, fileName: file.name, kind, mapping: mapping as Record<string, string> })
    if (!start.ok) {
      setMessage({ tone: 'error', text: ti.errors[start.error] })
      return
    }
    // Only the mapped columns travel; each row keeps its spreadsheet number.
    const used = [...new Set(Object.values(mapping).filter(Boolean) as string[])]
    const idx = used.map((h) => file.headers.indexOf(h))
    const totals: Totals = { inserted: 0, updated: 0, rejected: 0 }
    setProgress({ done: 0, total: file.rows.length })
    for (let i = 0; i < file.rows.length; i += IMPORT_BATCH) {
      const rows = file.rows.slice(i, i + IMPORT_BATCH).map((r, j) => {
        const cells: Record<string, string> = {}
        used.forEach((h, k) => (cells[h] = r[idx[k]] ?? ''))
        return { n: i + j + 2, cells }
      })
      const res = await loadBatchAction({ importId: start.importId, mapping: mapping as Record<string, string>, rows })
      if (!res.ok) {
        await finishImportAction(start.importId, true)
        setProgress(null)
        setMessage({ tone: 'error', text: ti.stopped.replace('{row}', String(i + 2)) })
        router.refresh()
        return
      }
      totals.inserted += res.inserted
      totals.updated += res.updated
      totals.rejected += res.rejected
      setProgress({ done: Math.min(i + IMPORT_BATCH, file.rows.length), total: file.rows.length })
    }
    await finishImportAction(start.importId, false)
    setProgress(null)
    setFile(null)
    if (inputRef.current) inputRef.current.value = ''
    setMessage({ tone: 'ok', text: '' })
    router.refresh()
  }

  const busy = reading || progress != null
  const first = file?.rows[0]

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div>
        <div className={LABEL}>{ti.title}</div>
        <p className="text-sm text-text-secondary">{ti.help}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className={`${OUTLINE_BTN} cursor-pointer`}>
          <UploadSimple size={16} weight="bold" />
          {ti.file}
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,.xls,text/csv"
            className="sr-only"
            disabled={busy}
            onChange={(e) => pick(e.target.files?.[0])}
          />
        </label>
        {reading ? <span className="text-sm text-text-secondary">{ti.reading}</span> : null}
        {file ? (
          <span className="text-sm text-foreground">
            {file.name} · {ti.rows.replace('{n}', file.rows.length.toLocaleString())}
          </span>
        ) : null}
      </div>

      {message?.tone === 'error' ? (
        <p className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">{message.text}</p>
      ) : null}
      {message?.tone === 'ok' && connection.imports[0]?.status === 'finished' ? (
        <p className="rounded-md border border-success/30 bg-success/5 px-3 py-2 text-sm text-foreground">{doneText(ti.done, connection.imports[0])}</p>
      ) : null}

      {file ? (
        <>
          <fieldset className="space-y-1">
            <legend className={LABEL}>{ti.kind}</legend>
            {(['full', 'update'] as const).map((k) => (
              <label key={k} className="flex items-center gap-2 text-sm text-foreground">
                <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} disabled={busy} />
                {k === 'full' ? ti.kindFull : ti.kindUpdate}
              </label>
            ))}
          </fieldset>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className={`${LABEL} px-3 py-2`}>{ti.ourField}</th>
                  <th className={`${LABEL} px-3 py-2`}>{ti.theirColumn}</th>
                  <th className={`${LABEL} px-3 py-2`}>{ti.sample}</th>
                </tr>
              </thead>
              <tbody>
                {SUPPLIER_FIELDS.map((f: SupplierField) => {
                  const h = mapping[f]
                  const sample = h && first ? first[file.headers.indexOf(h)] : ''
                  return (
                    <tr key={f} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-2 font-semibold text-foreground">
                        {t.supplierCatalog.fields[f]}
                        {f === 'style_number' ? <span className="ml-1 text-xs font-normal text-danger">({ti.required})</span> : null}
                      </td>
                      <td className="px-3 py-2">
                        <select
                          className={INPUT}
                          value={h ?? ''}
                          disabled={busy}
                          aria-label={t.supplierCatalog.fields[f]}
                          onChange={(e) => setMapping((m) => ({ ...m, [f]: e.target.value || undefined }))}
                        >
                          <option value="">{ti.notUsed}</option>
                          {file.headers.map((col) => (
                            <option key={col} value={col}>
                              {col}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="max-w-[18rem] truncate px-3 py-2 font-mono text-text-secondary">{sample}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={`${PRIMARY_BTN} h-11`} disabled={busy || !mapping.style_number} onClick={run}>
              {ti.start.replace('{n}', file.rows.length.toLocaleString())}
            </button>
            {progress ? (
              <span className="text-sm text-text-secondary">
                {ti.loading.replace('{done}', progress.done.toLocaleString()).replace('{total}', progress.total.toLocaleString())}
              </span>
            ) : null}
          </div>
        </>
      ) : null}
    </section>
  )
}

function doneText(template: string, i: SupplierConnectionView['imports'][number]): string {
  return template
    .replace('{inserted}', i.inserted.toLocaleString())
    .replace('{updated}', i.updated.toLocaleString())
    .replace('{costChanged}', i.cost_changed.toLocaleString())
    .replace('{rejected}', i.rejected.toLocaleString())
    .replace('{discontinued}', i.discontinued.toLocaleString())
}

function History({ connection }: { connection: SupplierConnectionView }) {
  const { t } = useI18n()
  const th = t.supplierCatalog.history
  const timeZone = useShopTimeZone()
  if (connection.imports.length === 0) return null
  const problems = connection.imports[0].problems ?? []
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className={LABEL}>{th.title}</div>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left">
            <th className={`${LABEL} py-2 pr-3`}>{th.file}</th>
            <th className={`${LABEL} py-2 pr-3`}>{th.when}</th>
            <th className={`${LABEL} py-2`}>{th.result}</th>
          </tr>
        </thead>
        <tbody>
          {connection.imports.map((i) => (
            <tr key={i.id} className="border-b border-border last:border-b-0">
              <td className="py-2 pr-3 text-foreground">{i.file_name}</td>
              <td className="py-2 pr-3 text-text-secondary">{shortDateTime(i.started_at, timeZone)}</td>
              <td className="py-2 text-text-secondary">
                {i.status === 'running' ? th.running : i.status === 'failed' ? `${th.failed} · ${i.error ?? ''}` : doneText(t.supplierCatalog.import.done, i)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {problems.length > 0 ? (
        <div>
          <div className={LABEL}>{th.problemsTitle}</div>
          <ul className="mt-1 grid grid-cols-1 gap-x-4 text-sm text-text-secondary sm:grid-cols-2">
            {problems.map((p, k) => (
              <li key={k}>
                {th.row.replace('{n}', String(p.row))}: {t.supplierCatalog.problems[p.reason as keyof typeof t.supplierCatalog.problems] ?? p.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

// ── Look up ────────────────────────────────────────────────────────────────

function Lookup({ connection, onEdit }: { connection: SupplierConnectionView; onEdit: (draft: CatalogItemDraft) => void }) {
  const { t } = useI18n()
  const tl = t.supplierCatalog.lookup
  const [q, setQ] = useState('')
  const [inStockOnly, setInStockOnly] = useState(true)
  const [hits, setHits] = useState<CatalogHit[] | null>(null)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    if (connection.counts.total === 0) return
    const n = ++seq.current
    const timer = setTimeout(() => {
      setLoading(true)
      searchCatalogAction(connection.id, q, inStockOnly, 0).then((r) => {
        if (n !== seq.current) return
        setHits(r.hits)
        setMore(r.more)
        setLoading(false)
      })
    }, q ? 250 : 0)
    return () => clearTimeout(timer)
  }, [connection.id, connection.counts.total, q, inStockOnly])

  const loadMore = () => {
    const n = ++seq.current
    setLoading(true)
    searchCatalogAction(connection.id, q, inStockOnly, hits?.length ?? 0).then((r) => {
      if (n !== seq.current) return
      setHits((h) => [...(h ?? []), ...r.hits])
      setMore(r.more)
      setLoading(false)
    })
  }

  const rows = useMemo(() => hits ?? [], [hits])

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className={LABEL}>{tl.title}</div>
      {connection.counts.total === 0 ? (
        <p className="text-sm text-text-secondary">{tl.empty}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[16rem] flex-1">
              <MagnifyingGlass size={16} weight="bold" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value)
                  setHits(null)
                }}
                placeholder={tl.placeholder}
                aria-label={tl.placeholder}
                className={`${INPUT} pl-9`}
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => {
                  setInStockOnly(e.target.checked)
                  setHits(null)
                }}
              />
              {tl.inStockOnly}
            </label>
          </div>
          {hits && rows.length === 0 && !loading ? <p className="text-sm text-text-secondary">{tl.none}</p> : null}
          {rows.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left">
                    <th className={`${LABEL} px-3 py-2`}>{tl.style}</th>
                    <th className={`${LABEL} px-3 py-2`}>{tl.item}</th>
                    <th className={`${LABEL} px-3 py-2 text-right`}>{tl.weight}</th>
                    <th className={`${LABEL} px-3 py-2 text-right`}>{tl.cost}</th>
                    <th className={`${LABEL} px-3 py-2 text-right`}>{tl.price}</th>
                    <th className={`${LABEL} px-3 py-2 text-right`}>{tl.msrp}</th>
                    <th className={`${LABEL} px-3 py-2`}>{tl.stock}</th>
                    <th className={`${LABEL} px-3 py-2`}>{tl.image}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((h) => (
                    <tr key={h.id} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-2 font-mono font-semibold text-foreground">
                        {h.styleNumber}
                        <button type="button" onClick={() => onEdit(draftFromHit(h))} className="block font-sans text-xs font-semibold text-blue hover:underline">
                          {t.supplierCatalog.addItem.edit}
                        </button>
                        <AddToInventory hit={h} />
                      </td>
                      <td className="px-3 py-2 text-foreground">
                        {h.description ?? '—'}
                        <span className="block text-xs text-text-secondary">
                          {[h.category, h.metal, h.karat, h.dimensions].filter(Boolean).join(' · ')}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono">{h.weightGrams != null ? `${h.weightGrams} g` : '—'}</td>
                      <td className="px-3 py-2 text-right font-mono">{h.cost != null ? formatMoney(h.cost) : '—'}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-foreground">{h.price != null ? formatMoney(h.price) : '—'}</td>
                      <td className="px-3 py-2 text-right font-mono text-text-secondary">{h.msrp != null ? formatMoney(h.msrp) : '—'}</td>
                      <td className="px-3 py-2">
                        {h.discontinued ? (
                          <span className="text-xs text-warning">{tl.discontinued}</span>
                        ) : h.inStock === false ? (
                          tl.no
                        ) : h.stockQty != null ? (
                          <span className="font-mono">{h.stockQty}</span>
                        ) : h.inStock ? (
                          tl.yes
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {h.imageUrls[0] ? (
                          <a href={h.imageUrls[0]} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue hover:underline" aria-label={tl.image}>
                            {/* The supplier's link, never a copy (rule 60). */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={thumb(h.imageUrls[0])} alt="" loading="lazy" className="h-12 w-12 rounded-md border border-border bg-background object-contain" />
                            {h.imageUrls.length > 1 ? <span className="text-xs font-semibold">+{h.imageUrls.length - 1}</span> : <ArrowSquareOut size={14} />}
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {more ? (
                <button type="button" disabled={loading} onClick={loadMore} className="w-full border-t border-border px-3 py-2.5 text-sm font-semibold text-blue hover:bg-background disabled:opacity-50">
                  {tl.more}
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}

// ── Add one item (patches/0218; Eddy, 2026-12-09) ──────────────────────────

/** Quality Gold's image server sizes on request: a small one for the screen
 *  (the full file is over 1 MB). The saved link stays the plain one. */
function thumb(url: string): string {
  return url.startsWith('https://images.jewelers.services/') && !url.includes('?') ? `${url}?w=300&h=300` : url
}

/** A saved item back into the form, to change it (cost, stock…). */
function draftFromHit(h: CatalogHit): CatalogItemDraft {
  const txt = (v: string | number | null) => (v == null ? '' : String(v))
  return {
    style_number: h.styleNumber,
    description: txt(h.description),
    category: txt(h.category),
    metal: txt(h.metal),
    karat: txt(h.karat),
    weight_grams: txt(h.weightGrams),
    dimensions: txt(h.dimensions),
    cost: txt(h.cost),
    msrp: txt(h.msrp),
    stock_qty: txt(h.stockQty),
    in_stock: h.inStock == null ? '' : h.inStock ? 'yes' : 'no',
    images: h.imageUrls.join('\n'),
  }
}

const EMPTY_DRAFT: CatalogItemDraft = {
  style_number: '', description: '', category: '', metal: '', karat: '', weight_grams: '',
  dimensions: '', cost: '', msrp: '', stock_qty: '', in_stock: '', images: '',
}

function AddItem({ connection, initial }: { connection: SupplierConnectionView; initial?: CatalogItemDraft }) {
  const { t } = useI18n()
  const ta = t.supplierCatalog.addItem
  const tf = t.supplierCatalog.fields
  const router = useRouter()
  const [draft, setDraft] = useState<CatalogItemDraft>(initial ?? EMPTY_DRAFT)
  const [shown, setShown] = useState(0)
  const [discontinued, setDiscontinued] = useState(false)
  const [filled, setFilled] = useState(false)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [pending, startTransition] = useTransition()
  const isQgold = connection.supplier === 'quality_gold'
  const set = (k: keyof CatalogItemDraft) => (v: string) => setDraft((d) => ({ ...d, [k]: v }))

  const fill = () => {
    setMessage(null)
    startTransition(async () => {
      const res = await fillFromQualityGoldAction(connection.id, draft.style_number)
      if (!res.ok) {
        setMessage({ tone: 'error', text: ta.errors[res.error] })
        return
      }
      // Keep a cost the clerk already typed: the public page has none.
      setDraft((d) => ({ ...res.item, cost: res.item.cost || d.cost }))
      setDiscontinued(res.discontinued)
      setFilled(true)
    })
  }

  const save = () => {
    setMessage(null)
    startTransition(async () => {
      const res = await saveCatalogItemAction(connection.id, draft)
      if (!res.ok) {
        const problems = (res.problems ?? [])
          .map((p) => t.supplierCatalog.problems[p as keyof typeof t.supplierCatalog.problems] ?? p)
          .join(', ')
        setMessage({ tone: 'error', text: res.error === 'invalid' ? ta.errors.invalid.replace('{problems}', problems || '—') : ta.errors.failed })
        return
      }
      setMessage({ tone: 'ok', text: ta.saved.replace('{style}', draft.style_number.trim().toUpperCase()) })
      setDraft(EMPTY_DRAFT)
      setFilled(false)
      setDiscontinued(false)
      router.refresh()
    })
  }

  const field = (k: Exclude<keyof CatalogItemDraft, 'in_stock' | 'images' | 'style_number'>, mono = false, wide = false) => (
    <label className={`text-sm font-semibold text-foreground ${wide ? 'sm:col-span-2' : ''}`}>
      {tf[k]}
      <input
        className={`${INPUT} mt-1 ${mono ? 'font-mono' : ''}`}
        inputMode={mono ? 'decimal' : undefined}
        value={draft[k]}
        disabled={pending}
        onChange={(e) => set(k)(e.target.value)}
      />
    </label>
  )
  const images = draft.images.split(/\s+/).filter((u) => /^https?:\/\//i.test(u))
  const bigImage = images[Math.min(shown, images.length - 1)]

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div>
        <div className={LABEL}>{ta.title}</div>
        <p className="text-sm text-text-secondary">{ta.help}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-semibold text-foreground">
          {ta.style}
          <input
            className={`${INPUT} mt-1 w-56 font-mono uppercase`}
            value={draft.style_number}
            maxLength={80}
            disabled={pending}
            onChange={(e) => set('style_number')(e.target.value.toUpperCase())}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && isQgold && draft.style_number.trim()) {
                e.preventDefault()
                fill()
              }
            }}
          />
        </label>
        {isQgold ? (
          <button type="button" className={`${OUTLINE_BTN} h-11`} disabled={pending || !draft.style_number.trim()} onClick={fill}>
            <MagnifyingGlass size={16} weight="bold" />
            {pending && !filled ? ta.filling : ta.fill}
          </button>
        ) : null}
      </div>

      {message ? (
        <p className={`rounded-md border px-3 py-2 text-sm ${message.tone === 'error' ? 'border-danger/30 bg-danger/5 text-danger' : 'border-success/30 bg-success/5 text-foreground'}`}>
          {message.text}
        </p>
      ) : null}
      {discontinued ? <p className="text-sm text-warning">{ta.discontinued}</p> : null}

      {draft.style_number.trim() ? (
        <div className="flex flex-wrap gap-4">
          {bigImage ? (
            // Links to the supplier's images, never copies (rule 60). Every
            // picture: click a small one to see it large.
            <div className="w-64 space-y-2">
              <a href={bigImage} target="_blank" rel="noopener noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={thumb(bigImage)} alt={draft.description || draft.style_number} className="h-64 w-64 rounded-xl border border-border bg-background object-contain" />
              </a>
              {images.length > 1 ? (
                <div className="flex flex-wrap gap-2">
                  {images.map((u, i) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setShown(i)}
                      aria-label={`${ta.picture} ${i + 1}`}
                      className={`rounded-md border ${i === shown ? 'border-blue ring-2 ring-blue/30' : 'border-border'}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={thumb(u)} alt="" loading="lazy" className="h-14 w-14 rounded-md bg-background object-contain" />
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          <div className="grid min-w-[18rem] flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
            {field('description', false, true)}
            {field('category')}
            {field('metal')}
            {field('karat')}
            {field('weight_grams', true)}
            {field('dimensions', false, true)}
            <div>
              {field('cost', true)}
              {isQgold ? <span className="mt-1 block text-xs text-text-secondary">{ta.costHint}</span> : null}
            </div>
            {field('msrp', true)}
            {field('stock_qty', true)}
            <label className="text-sm font-semibold text-foreground">
              {tf.in_stock}
              <select className={`${INPUT} mt-1`} value={draft.in_stock} disabled={pending} onChange={(e) => set('in_stock')(e.target.value)}>
                <option value="">—</option>
                <option value="yes">{t.supplierCatalog.lookup.yes}</option>
                <option value="no">{t.supplierCatalog.lookup.no}</option>
              </select>
            </label>
            <label className="text-sm font-semibold text-foreground sm:col-span-2">
              {ta.images}
              <textarea className={`${INPUT} mt-1 h-20 font-mono text-xs`} value={draft.images} disabled={pending} onChange={(e) => set('images')(e.target.value)} />
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <button type="button" className={`${PRIMARY_BTN} h-11`} disabled={pending} onClick={save}>
                {ta.save}
              </button>
              <button
                type="button"
                className={OUTLINE_BTN}
                disabled={pending}
                onClick={() => {
                  setDraft(EMPTY_DRAFT)
                  setFilled(false)
                  setDiscontinued(false)
                  setMessage(null)
                }}
              >
                {ta.clear}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}

// ── Add to inventory (Eddy, 2026-12-09) ─────────────────────────────────────

/** One piece of this catalog item into store inventory: asks once, then
 *  links to the new piece. A cost is needed first (Edit → Your cost). */
function AddToInventory({ hit }: { hit: CatalogHit }) {
  const { t } = useI18n()
  const tv = t.supplierCatalog.toInventory
  const [asking, setAsking] = useState(false)
  const [pending, startTransition] = useTransition()
  const [added, setAdded] = useState<{ id: string; sku: string; photos: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (added) {
    return (
      <a href={`/inventory/${added.id}`} className="block font-sans text-xs font-semibold text-success hover:underline">
        {(added.photos > 0 ? tv.addedPhotos.replace('{n}', String(added.photos)) : tv.added).replace('{sku}', added.sku)}
      </a>
    )
  }
  if (hit.cost == null) return <span className="block font-sans text-xs font-normal text-text-secondary">{tv.needCost}</span>
  return (
    <span className="block font-sans text-xs">
      {asking ? (
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-foreground">{tv.confirm}</span>
          <button
            type="button"
            disabled={pending}
            className="font-semibold text-blue hover:underline"
            onClick={() =>
              startTransition(async () => {
                setError(null)
                const res = await addCatalogItemToInventoryAction(hit.id)
                if (!res.ok) {
                  setError(tv.errors[res.error])
                  setAsking(false)
                  return
                }
                setAdded({ id: res.inventoryId, sku: res.sku, photos: res.photos })
              })
            }
          >
            {tv.yes}
          </button>
          <button type="button" disabled={pending} className="text-text-secondary hover:underline" onClick={() => setAsking(false)}>
            {tv.no}
          </button>
        </span>
      ) : (
        <button type="button" className="font-semibold text-blue hover:underline" onClick={() => setAsking(true)}>
          {tv.button}
        </button>
      )}
      {error ? <span className="block text-danger">{error}</span> : null}
    </span>
  )
}
