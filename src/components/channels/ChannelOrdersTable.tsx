'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import { absoluteTimestamp } from '@/lib/format/datetime'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { CHANNEL_LABEL } from '@/lib/channels/types'
import type { ChannelOrderRow } from '@/lib/channels/channels-server'
import { resolveChannelOrderAction, retryChannelOrderAction } from '@/app/(staff)/pos/online-orders/channel-actions'

const STATUS_TONE: Record<string, string> = {
  new: 'border-info/30 bg-info/10 text-info',
  sale_created: 'border-success/30 bg-success/10 text-success',
  needs_attention: 'border-warning/30 bg-warning/10 text-warning',
  ignored: 'border-border bg-background text-muted',
}

/**
 * Online orders → Shopify / WooCommerce and Needs attention (patches/0275).
 * An order needing attention says what is wrong, line by line, as the
 * database found it; Try again books it the same way the webhook did.
 */
export function ChannelOrdersTable({ rows, attention }: { rows: ChannelOrderRow[]; attention: boolean }) {
  const { t } = useI18n()
  const c = t.salesChannels
  const timeZone = useShopTimeZone()
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const reasons = c.reasons as Record<string, string>
  const statuses = c.orderStatus as Record<string, string>

  const retry = (r: ChannelOrderRow) => {
    setMsg(null)
    start(async () => {
      const res = await retryChannelOrderAction(r.id)
      if (!res.ok) setMsg({ ok: false, text: c.orderErrors[res.error] })
      else if (res.status === 'sale_created') setMsg({ ok: true, text: c.retryBooked })
      else setMsg({ ok: false, text: c.retryStill.replace('{reason}', reasons[res.reason ?? ''] ?? res.reason ?? '') })
      router.refresh()
    })
  }
  const resolve = (r: ChannelOrderRow) => {
    const note = window.prompt(c.handledPrompt, '')
    if (note === null) return
    setMsg(null)
    start(async () => {
      const res = await resolveChannelOrderAction(r.id, note)
      if (!res.ok) setMsg({ ok: false, text: c.orderErrors[res.error] })
      router.refresh()
    })
  }

  const detailLine = (d: Record<string, unknown>): string => {
    const sku = typeof d.sku === 'string' ? d.sku : ''
    if (d.reason === 'not_available' && typeof d.sale_number === 'string') {
      return c.soldHere
        .replace('{sku}', sku)
        .replace('{sale}', d.sale_number)
        .replace('{date}', typeof d.sold_at === 'string' ? absoluteTimestamp(d.sold_at, timeZone) : '')
    }
    const why = reasons[String(d.reason ?? '')] ?? String(d.reason ?? '')
    return sku ? `${c.lineSku.replace('{sku}', sku)}: ${why}` : why
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">{attention ? c.attentionHelp : c.ordersHelp}</p>
      {attention ? <p className="text-xs text-muted">{c.windowWarning}</p> : null}
      {msg ? <p role="status" className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}
      <section className="rounded-xl border border-border bg-card">
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">{c.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
                  <th className="px-5 py-2 font-semibold">{c.columns.order}</th>
                  <th className="px-3 py-2 font-semibold">{c.columns.channel}</th>
                  <th className="px-3 py-2 font-semibold">{c.columns.customer}</th>
                  <th className="px-3 py-2 font-semibold">{c.columns.status}</th>
                  <th className="px-3 py-2 font-semibold">{c.columns.received}</th>
                  <th className="px-5 py-2 text-right font-semibold">{c.columns.total}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-background">
                    <td className="px-5 py-2 font-mono">
                      {r.number}
                      {r.saleId ? (
                        <div className="font-sans text-xs">
                          <Link href={`/pos/sales/${r.saleId}`} className="text-blue hover:text-blue-2">
                            {c.columns.sale} {r.saleNumber ?? ''}
                          </Link>
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-foreground">{CHANNEL_LABEL[r.kind]}</td>
                    <td className="px-3 py-2 text-foreground">{r.customer ?? '—'}</td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_TONE[r.status] ?? ''}`}>
                        {statuses[r.status] ?? r.status}
                      </span>
                      {r.status === 'needs_attention' ? (
                        <ul className="mt-1 space-y-0.5 text-xs text-foreground">
                          {(r.detail.length ? r.detail : [{ reason: r.reason }]).map((d, i) => (
                            <li key={i}>{detailLine(d)}</li>
                          ))}
                        </ul>
                      ) : null}
                      {r.status === 'ignored' && r.resolvedNote ? (
                        <div className="mt-1 text-xs text-muted">{c.handledNote.replace('{note}', r.resolvedNote)}</div>
                      ) : null}
                      {/* Shopify told Sol afterwards (patches/0276): nothing is undone by itself. */}
                      {r.channelCancelledAt ? (
                        <div className="mt-1 text-xs text-warning">{c.channelCancelled.replace('{channel}', CHANNEL_LABEL[r.kind])}</div>
                      ) : null}
                      {r.channelRefundedAt ? (
                        <div className="mt-1 text-xs text-warning">{c.channelRefunded.replace('{channel}', CHANNEL_LABEL[r.kind])}</div>
                      ) : null}
                      {r.status === 'needs_attention' ? (
                        <span className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => retry(r)}
                            className="rounded-xl border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-blue disabled:opacity-50"
                          >
                            {c.retry}
                          </button>
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => resolve(r)}
                            className="rounded-xl border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-blue disabled:opacity-50"
                          >
                            {c.markHandled}
                          </button>
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-muted">{absoluteTimestamp(r.receivedAt, timeZone)}</td>
                    <td className="px-5 py-2 text-right font-mono">{formatMoney(r.total)}</td>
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
