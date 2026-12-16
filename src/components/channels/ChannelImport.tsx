'use client'

/**
 * "Import products" on the Shopify and WooCommerce settings pages (rule 73;
 * Eddy, 2026-12-16): find the channel's products Sol does not have, pick
 * (all ticked), import, read what happened. Display + the two actions the
 * page passes in; every rule is on the server (import.ts / import-server.ts).
 */

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { DownloadSimple } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import { MAX_PIECES_PER_PRODUCT } from '@/lib/channels/import'
import type { ImportPreview, ImportReport, ImportResult } from '@/lib/channels/import-server'

type Fail = { ok: false; error: string }

export function ChannelImportSection({
  channel,
  preview,
  run,
}: {
  /** "Shopify" | "WooCommerce" (a brand, not translated). */
  channel: string
  preview: () => Promise<{ ok: true; preview: ImportPreview } | Fail>
  run: (ids: string[]) => Promise<ImportResult>
}) {
  const { t } = useI18n()
  const s = t.salesChannels.importProducts
  const fill = (text: string, vars: Record<string, string | number>) =>
    Object.entries({ channel, ...vars }).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), text)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [list, setList] = useState<ImportPreview | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [report, setReport] = useState<ImportReport | null>(null)

  const errText = (code: string, extra: Record<string, string | number> = {}) =>
    fill((s.errors as Record<string, string>)[code] ?? `${s.errors.generic} (${code})`, extra)

  const chosen = useMemo(() => (list ? list.offered.filter((o) => picked.has(o.remoteProductId)) : []), [list, picked])
  const pieceCount = chosen.reduce((n, o) => n + o.pieces, 0)
  const overRun = !!list && pieceCount > list.maxPiecesPerRun

  function onFind() {
    setError(null)
    setReport(null)
    setList(null)
    startTransition(async () => {
      const r = await preview()
      if (!r.ok) return setError(errText(r.error))
      setList(r.preview)
      setPicked(new Set(r.preview.offered.map((o) => o.remoteProductId)))
    })
  }

  function onImport() {
    if (!list || chosen.length === 0 || overRun) return
    if (!confirm(fill(s.confirm, { products: chosen.length, pieces: pieceCount }))) return
    setError(null)
    startTransition(async () => {
      const r = await run(chosen.map((o) => o.remoteProductId))
      if (!r.ok) return setError(errText(r.error, { max: r.max ?? '', n: r.pieceCount ?? '' }))
      setReport(r.report)
      setList(null)
    })
  }

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const skipText = (why: string) => fill((s.skipWhy as Record<string, string>)[why] ?? why, { max: MAX_PIECES_PER_PRODUCT })

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
      <h2 className="font-semibold">{s.title}</h2>
      <p className="text-text-secondary">{fill(s.help, {})}</p>
      <button
        type="button"
        disabled={pending}
        onClick={onFind}
        className="rounded-xl border border-border bg-card px-3 py-2 text-sm hover:bg-background disabled:opacity-50"
      >
        {pending && !list ? fill(s.finding, {}) : s.find}
      </button>

      {error ? <div className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-danger">{error}</div> : null}

      {list ? (
        <div className="space-y-3">
          {list.catalogListed === false ? (
            <p className="rounded-xl border border-warning/30 bg-warning/5 px-3 py-2">{fill(s.catalogOff, {})}</p>
          ) : null}
          {!list.complete ? <p className="text-muted">{s.incomplete}</p> : null}
          {list.offered.length === 0 ? (
            <p className="text-muted">{fill(s.none, {})}</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2 text-xs">
                <button type="button" className="text-blue hover:underline" onClick={() => setPicked(new Set(list.offered.map((o) => o.remoteProductId)))}>
                  {s.selectAll}
                </button>
                <button type="button" className="text-blue hover:underline" onClick={() => setPicked(new Set())}>
                  {s.selectNone}
                </button>
              </div>
              <div className="max-h-[28rem] overflow-auto rounded-xl border border-border">
                <table className="w-full text-left">
                  <thead className="sticky top-0 bg-background text-xs text-muted">
                    <tr>
                      <th className="w-8 px-2 py-2" />
                      <th className="px-2 py-2">{s.columns.product}</th>
                      <th className="px-2 py-2">{s.columns.sku}</th>
                      <th className="px-2 py-2 text-right">{s.columns.price}</th>
                      <th className="px-2 py-2">{s.columns.stock}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.offered.map((o) => (
                      <tr key={o.remoteProductId} className="border-t border-border align-middle">
                        <td className="px-2 py-2">
                          <input
                            type="checkbox"
                            aria-label={o.title}
                            checked={picked.has(o.remoteProductId)}
                            onChange={() => toggle(o.remoteProductId)}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex items-center gap-2">
                            {o.imageUrl ? (
                              // A remote thumbnail shown as is (the server copies the photos on import).
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={o.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-10 w-10 shrink-0 rounded-md border border-border object-cover" />
                            ) : (
                              <span className="h-10 w-10 shrink-0 rounded-md border border-border bg-background" />
                            )}
                            <span>
                              {o.title}
                              <span className="block text-xs text-muted">{fill(s.photos, { n: o.photos })}</span>
                            </span>
                          </div>
                        </td>
                        <td className="px-2 py-2">
                          <span className="font-mono text-xs">{o.sku ?? s.noSku}</span>
                          <span className="block text-xs text-muted">{o.keepsSku ? s.skuKept : s.skuNew}</span>
                        </td>
                        <td className="px-2 py-2 text-right font-mono">{formatMoney(Number(o.price))}</td>
                        <td className="px-2 py-2">
                          {o.quantityUnknown ? s.stockUnknown : o.pieces === 1 ? s.onePiece : fill(s.pieces, { n: o.pieces })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {overRun ? <p className="text-danger">{fill(s.overRun, { max: list.maxPiecesPerRun })}</p> : null}
              <p className="text-xs text-muted">{fill(s.masterNote, {})}</p>
              <button
                type="button"
                disabled={pending || chosen.length === 0 || overRun}
                onClick={onImport}
                className="inline-flex items-center gap-1 rounded-xl bg-gold px-4 py-2 font-bold text-navy hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
              >
                <DownloadSimple size={14} weight="bold" />
                {pending ? s.importing : fill(s.importButton, { products: chosen.length, pieces: pieceCount })}
              </button>
            </>
          )}
          {list.skipped.length > 0 ? (
            <div>
              <h3 className="font-semibold">{fill(s.skippedTitle, { n: list.skipped.length })}</h3>
              <ul className="mt-1 max-h-64 list-disc overflow-auto pl-5 text-xs text-muted">
                {list.skipped.slice(0, 300).map((x) => (
                  <li key={x.remoteProductId}>
                    {x.title}
                    {x.sku ? <span className="font-mono"> ({x.sku})</span> : null} — {skipText(x.why)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      {report ? <ImportReportView report={report} fill={fill} skipText={skipText} /> : null}
    </section>
  )
}

function ImportReportView({
  report,
  fill,
  skipText,
}: {
  report: ImportReport
  fill: (text: string, vars: Record<string, string | number>) => string
  skipText: (why: string) => string
}) {
  const { t } = useI18n()
  const s = t.salesChannels.importProducts
  return (
    <div className="space-y-3 rounded-xl border border-success/30 bg-success/5 p-3">
      <h3 className="font-semibold">{s.reportTitle}</h3>
      <p>{fill(s.reportSummary, { pieces: report.pieceCount, products: report.created.length, linked: report.linkedCount })}</p>
      {report.linkedCount > 0 ? <p>{fill(s.quantityNote, {})}</p> : null}
      {report.costToFill > 0 ? <p>{fill(s.costNote, {})}</p> : null}
      <p>{fill(s.photosNote, { saved: report.photos.saved, refused: report.photos.refused, failed: report.photos.failed })}</p>
      {report.created.length > 0 ? (
        <ul className="max-h-80 space-y-1 overflow-auto">
          {report.created.map((c) => (
            <li key={c.remoteProductId} className="rounded-lg border border-border bg-card px-2 py-1">
              <div className="font-medium">{c.title}</div>
              <div className="flex flex-wrap gap-x-2 text-xs">
                {c.pieces.map((p) => (
                  <Link key={p.id} href={`/inventory/${p.id}`} className="font-mono text-blue hover:underline">
                    {p.sku}
                  </Link>
                ))}
              </div>
              <div className={`text-xs ${c.linked ? 'text-success' : 'text-warning'}`}>
                {c.linked
                  ? fill(s.linked, { sku: c.pieces[0]?.sku ?? '' })
                  : fill(s.notLinked, { why: (s.unlinkedWhy as Record<string, string>)[c.unlinkedWhy ?? 'link_failed'] ?? '' })}
                {c.linked && c.channelQuantity !== null && c.channelQuantity !== 1 ? ` ${fill(s.qtyWas, { n: c.channelQuantity })}` : ''}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {report.changed.length > 0 ? (
        <div>
          <h4 className="font-semibold">{fill(s.changedTitle, { n: report.changed.length })}</h4>
          <ul className="mt-1 list-disc pl-5 text-xs text-muted">
            {report.changed.map((x) => (
              <li key={x.remoteProductId}>
                {x.title || x.remoteProductId} — {skipText(x.why)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {report.failed.length > 0 ? (
        <div>
          <h4 className="font-semibold text-danger">{fill(s.failedTitle, { n: report.failed.length })}</h4>
          <ul className="mt-1 list-disc pl-5 text-xs text-muted">
            {report.failed.map((x) => (
              <li key={x.remoteProductId}>
                {x.title} — {(s.failedWhy as Record<string, string>)[x.why] ?? x.why}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
