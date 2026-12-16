'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Bank, Globe } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { formatMoney } from '@/lib/format/money'
import { absoluteTimestamp } from '@/lib/format/datetime'
import { ORDER_STATUS_TONE } from '@/components/store/order-status'
import { releaseZelleOrderAction, zelleReceivedOrderAction } from './actions'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { PickupCodeScanBox } from './scan-box'
import { ChannelOrdersTable } from '@/components/channels/ChannelOrdersTable'
import type { ChannelOrderRow } from '@/lib/channels/channels-server'

export type OrderTab = 'action' | 'zelle' | 'refund' | 'done' | 'all' | 'channel' | 'attention'

export type OrderRow = {
  id: string
  orderNumber: string
  customer: string
  fulfillment: 'pickup' | 'ship'
  total: number
  status: string
  paidAt: string | null
  /** Until when the pieces stay held (Waiting for Zelle). */
  expiresAt: string
  /** Started on the shop's own website (online_orders.source = 'site'). */
  fromWebsite: boolean
}

const TABS: OrderTab[] = ['action', 'zelle', 'refund', 'done', 'all', 'channel', 'attention']

export default function OnlineOrdersContent({
  rows,
  tab,
  channelRows,
  attentionCount,
}: {
  rows: OrderRow[]
  tab: OrderTab
  /** Shopify / WooCommerce orders (patches/0275), on the two channel tabs. */
  channelRows: ChannelOrderRow[]
  /** Channel orders waiting for staff (Needs attention). */
  attentionCount: number
}) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const o = t.onlineOrders
  const statuses = o.statuses as Record<string, string>
  const zelleErrors = t.liveSale.finishErrors as Record<string, string>
  const router = useRouter()
  const [pending, start] = useTransition()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const received = (r: OrderRow) => {
    const ref = window.prompt(
      t.liveSale.zelleReceivedPrompt.replace('{total}', formatMoney(r.total)).replace('{number}', r.orderNumber),
      '',
    )
    if (ref === null) return
    setMsg(null)
    start(async () => {
      const res = await zelleReceivedOrderAction(r.id, ref)
      setMsg(res.ok ? { ok: true, text: t.liveSale.zelleDone.replace('{number}', r.orderNumber) } : { ok: false, text: zelleErrors[res.error] ?? zelleErrors.generic })
      router.refresh()
    })
  }
  const release = (r: OrderRow) => {
    if (!window.confirm(o.zelleReleaseConfirm.replace('{number}', r.orderNumber))) return
    start(async () => {
      await releaseZelleOrderAction(r.id)
      router.refresh()
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Globe size={28} className="text-gold" />
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{o.title}</h1>
          <p className="text-sm text-muted">{o.subtitle}</p>
        </div>
      </div>

      <PickupCodeScanBox />

      <div className="flex flex-wrap gap-2">
        {TABS.map((k) => (
          <Link
            key={k}
            href={k === 'action' ? '/pos/online-orders' : `/pos/online-orders?tab=${k}`}
            className={`rounded-full border px-3 py-1 text-sm ${
              k === tab ? 'border-blue bg-blue/10 font-semibold text-blue' : 'border-border bg-card text-foreground hover:bg-background'
            }`}
          >
            {o.tabs[k]}
            {k === 'attention' && attentionCount > 0 ? (
              <span className="ml-1 rounded-full bg-warning/15 px-1.5 text-xs font-semibold text-warning">{attentionCount}</span>
            ) : null}
          </Link>
        ))}
      </div>

      {tab === 'zelle' ? <p className="text-sm text-muted">{o.zelleHelp}</p> : null}
      {msg ? <p className={`text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>{msg.text}</p> : null}

      {tab === 'channel' || tab === 'attention' ? (
        <ChannelOrdersTable rows={channelRows} attention={tab === 'attention'} />
      ) : (
      <section className="rounded-xl border border-border bg-card">
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted">{o.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
                  <th className="px-5 py-2 font-semibold">{o.columns.number}</th>
                  <th className="px-3 py-2 font-semibold">{o.columns.customer}</th>
                  <th className="px-3 py-2 font-semibold">{o.columns.fulfillment}</th>
                  <th className="px-3 py-2 font-semibold">{o.columns.status}</th>
                  <th className="px-3 py-2 font-semibold">{o.columns.paid}</th>
                  <th className="px-5 py-2 text-right font-semibold">{o.columns.total}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-background">
                    <td className="px-5 py-2">
                      <Link href={`/pos/online-orders/${r.id}`} className="font-mono text-blue hover:text-blue-2">
                        {r.orderNumber}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-foreground">
                      {r.customer}
                      {r.fromWebsite ? (
                        <span className="ml-2 inline-flex rounded-md bg-info/10 px-1.5 py-0.5 text-xs text-info">{o.fromWebsite}</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-muted">{o.fulfillment[r.fulfillment]}</td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${ORDER_STATUS_TONE[r.status] ?? ''}`}>
                        {statuses[r.status] ?? r.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-muted">
                      {tab === 'zelle'
                        ? o.zelleUntil.replace('{date}', absoluteTimestamp(r.expiresAt, timeZone))
                        : r.paidAt
                          ? absoluteTimestamp(r.paidAt, timeZone)
                          : '—'}
                    </td>
                    <td className="px-5 py-2 text-right font-mono">
                      {formatMoney(r.total)}
                      {tab === 'zelle' ? (
                        <span className="mt-1 flex justify-end gap-2 font-sans">
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => received(r)}
                            className="inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-blue disabled:opacity-50"
                          >
                            <Bank size={14} /> {t.liveSale.zelleReceived}
                          </button>
                          <button
                            type="button"
                            disabled={pending}
                            onClick={() => release(r)}
                            className="inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-semibold text-danger hover:border-danger disabled:opacity-50"
                          >
                            {t.liveSale.release}
                          </button>
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
    </div>
  )
}
