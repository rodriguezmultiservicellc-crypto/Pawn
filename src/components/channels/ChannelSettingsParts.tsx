'use client'

/**
 * Pieces the sales-channel settings pages share (Shopify, WooCommerce —
 * rule 73). Display only; every word comes from the page's dictionary.
 */

import type { LinkSkip } from '@/lib/channels/shopify/ops'

export function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{k}</dt>
      <dd className={mono ? 'break-all font-mono' : ''}>{v}</dd>
    </div>
  )
}

function SkuList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null
  return (
    <div>
      <h3 className="font-semibold">
        {title} ({items.length})
      </h3>
      <p className="mt-1 max-h-40 overflow-auto font-mono text-xs text-muted">{items.slice(0, 300).join(', ')}</p>
    </div>
  )
}

export type LinkReportView = {
  linked: number
  already: number
  notInSol: Array<{ sku: string }>
  notForSale: Array<{ sku: string }>
  taken: Array<{ sku: string }>
  skipped: LinkSkip[]
  complete: boolean
}

export type LinkReportLabels = {
  linkTitle: string
  linkSummary: string
  linkIncomplete: string
  linkNotInSol: string
  linkNotForSale: string
  linkTaken: string
  linkSkipped: string
  linkNeverGuess: string
  skipWhy: Record<LinkSkip['why'], string>
}

/** What "Link existing products by SKU" did. */
export function LinkReportSection({ report, labels: s }: { report: LinkReportView; labels: LinkReportLabels }) {
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm">
      <h2 className="font-semibold">{s.linkTitle}</h2>
      <p>
        {s.linkSummary.replace('{linked}', String(report.linked)).replace('{already}', String(report.already))}
        {report.complete ? '' : ` ${s.linkIncomplete}`}
      </p>
      <SkuList title={s.linkNotInSol} items={report.notInSol.map((x) => x.sku)} />
      <SkuList title={s.linkNotForSale} items={report.notForSale.map((x) => x.sku)} />
      <SkuList title={s.linkTaken} items={report.taken.map((x) => x.sku)} />
      {report.skipped.length > 0 ? (
        <div>
          <h3 className="font-semibold">{s.linkSkipped.replace('{n}', String(report.skipped.length))}</h3>
          <ul className="mt-1 max-h-64 list-disc overflow-auto pl-5 text-xs text-muted">
            {report.skipped.slice(0, 200).map((x, i) => (
              <li key={i}>
                {x.title}
                {x.sku ? <span className="font-mono"> ({x.sku})</span> : null} — {s.skipWhy[x.why]}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-xs text-muted">{s.linkNeverGuess}</p>
    </section>
  )
}
