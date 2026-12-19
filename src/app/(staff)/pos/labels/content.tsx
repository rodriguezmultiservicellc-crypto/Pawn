'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS, INPUT, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { shopDateTime } from '@/lib/format/datetime'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { canRingUp, canVoid, LABEL_STATUSES, type LabelStatus } from '@/lib/shipping/labels'
import type { LabelRow } from '@/lib/shipping/labels-server'
import { useLabelError } from '@/components/shipping/useLabelError'
import { labelFileAction, refreshLabelAction, ringUpLabelAction, voidLabelAction } from './actions'

const money = (cents: number | null) => (cents == null ? '—' : formatMoney(cents / 100))

const STATUS_TONE: Record<LabelStatus, string> = {
  rated: 'bg-background text-muted',
  purchasing: 'bg-background text-muted',
  purchased: 'bg-info/10 text-info',
  in_transit: 'bg-info/10 text-info',
  delivered: 'bg-success/10 text-success',
  returned: 'bg-warning/10 text-warning',
  failure: 'bg-danger/10 text-danger',
  refund_requested: 'bg-warning/10 text-warning',
  voided: 'bg-background text-muted',
}

export default function LabelsList({
  rows,
  status,
  configured,
  testMode,
  canVoid: mayVoid,
  canRingUp: maySell,
  canSettings,
}: {
  /** null = the list could not be read. */
  rows: LabelRow[] | null
  status: LabelStatus | null
  configured: boolean
  testMode: boolean
  canVoid: boolean
  canRingUp: boolean
  canSettings: boolean
}) {
  const { t } = useI18n()
  const x = t.shippingLabels
  const tz = useShopTimeZone()
  const router = useRouter()
  const errorText = useLabelError()
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [, start] = useTransition()

  function run(id: string, what: () => Promise<void>) {
    setBusy(id)
    setMessage(null)
    start(async () => {
      try {
        await what()
      } finally {
        setBusy(null)
      }
    })
  }

  const print = (id: string) =>
    run(id, async () => {
      const r = await labelFileAction(id)
      if (!r.ok) return setMessage({ tone: 'error', text: errorText(r) })
      window.open(r.url, '_blank', 'noopener')
    })
  const refresh = (id: string) =>
    run(id, async () => {
      const r = await refreshLabelAction(id)
      if (!r.ok) return setMessage({ tone: 'error', text: errorText(r) })
      router.refresh()
    })
  const voidIt = (id: string) => {
    if (!window.confirm(x.actions.voidConfirm)) return
    run(id, async () => {
      const r = await voidLabelAction(id)
      if (!r.ok) return setMessage({ tone: 'error', text: errorText(r) })
      setMessage({ tone: 'ok', text: x.actions.voidAsked })
      router.refresh()
    })
  }
  const ringUp = (id: string) =>
    run(id, async () => {
      const r = await ringUpLabelAction(id)
      if (!r.ok) return setMessage({ tone: 'error', text: errorText(r) })
      router.push(`/pos/sales/${r.saleId}`)
    })

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{x.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canSettings && (
            <Link href="/settings/shipping-labels" className={OUTLINE_BTN}>
              {x.settingsLink}
            </Link>
          )}
          {configured && (
            <Link href="/pos/labels/new" className={`${PRIMARY_BTN} h-11`}>
              {x.newLabel}
            </Link>
          )}
        </div>
      </header>

      {!configured && <p className="rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm text-foreground">{x.errors.not_configured}</p>}
      {testMode && <p className="rounded-xl border border-info/40 bg-info/10 px-4 py-3 text-sm text-foreground">{x.testMode}</p>}
      {message && (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm ${message.tone === 'error' ? 'border-danger/50 bg-danger/10 text-danger' : 'border-success/50 bg-success/10 text-foreground'}`}
        >
          {message.text}
        </p>
      )}

      <label className="block max-w-xs text-sm">
        <span className="sr-only">{x.col.status}</span>
        <select
          className={INPUT}
          value={status ?? ''}
          onChange={(e) => router.push(e.target.value ? `/pos/labels?status=${e.target.value}` : '/pos/labels')}
        >
          <option value="">{x.allStatuses}</option>
          {LABEL_STATUSES.filter((s) => s !== 'rated' && s !== 'purchasing').map((s) => (
            <option key={s} value={s}>
              {x.status[s]}
            </option>
          ))}
        </select>
      </label>

      {rows == null ? (
        <p role="alert" className="text-sm text-danger">{x.errors.failed}</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-6 text-sm text-text-secondary">{x.empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2">{x.col.date}</th>
                <th className="px-3 py-2">{x.col.customer}</th>
                <th className="px-3 py-2">{x.col.shipTo}</th>
                <th className="px-3 py-2">{x.col.service}</th>
                <th className="px-3 py-2">{x.col.status}</th>
                <th className="px-3 py-2 text-right">{x.col.total}</th>
                <th className="px-3 py-2">{x.col.sale}</th>
                <th className="px-3 py-2">
                  <span className="sr-only">{x.col.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0 align-top">
                  <td className="px-3 py-2 whitespace-nowrap">{shopDateTime(r.createdAt, tz)}</td>
                  <td className="px-3 py-2">
                    <Link href={`/customers/${r.customerId}`} className={`text-blue hover:underline ${FOCUS}`}>
                      {r.customerName || '—'}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    {r.toName}
                    <span className="block text-xs text-muted">{r.toPlace}</span>
                  </td>
                  <td className="px-3 py-2">
                    {[r.carrier, r.service].filter(Boolean).join(' ') || '—'}
                    {r.trackingCode && <span className="block font-mono text-xs text-muted">{r.trackingCode}</span>}
                    {r.mode === 'test' && <span className="block text-xs text-info">{x.testBadge}</span>}
                  </td>
                  <td className="px-3 py-2">
                    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_TONE[r.status]}`}>{x.status[r.status]}</span>
                    {r.trackingDetail && <span className="block text-xs text-muted">{r.trackingDetail}</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {money(r.totalCents)}
                    <span className="block text-xs text-muted">
                      {money(r.costCents)} + {money(r.markupCents)}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {r.saleId ? (
                      <Link href={`/pos/sales/${r.saleId}`} className={`text-blue hover:underline ${FOCUS}`}>
                        {r.saleNumber ?? x.actions.openSale}
                      </Link>
                    ) : canRingUp({ status: r.status, total_charged: r.totalCents == null ? null : r.totalCents / 100 }, false) ? (
                      <span className="text-xs font-semibold text-warning">{x.notRungUp}</span>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {r.hasFile && (
                        <button type="button" disabled={busy === r.id} onClick={() => print(r.id)} className={`${OUTLINE_BTN} h-9 px-3`}>
                          {x.actions.print}
                        </button>
                      )}
                      {maySell && !r.saleId && canRingUp({ status: r.status, total_charged: r.totalCents == null ? null : r.totalCents / 100 }, false) && (
                        <button type="button" disabled={busy === r.id} onClick={() => ringUp(r.id)} className={`${PRIMARY_BTN} h-9 px-3 text-sm`}>
                          {x.actions.ringUp}
                        </button>
                      )}
                      {configured && r.status !== 'voided' && (
                        <button type="button" disabled={busy === r.id} onClick={() => refresh(r.id)} className={`${OUTLINE_BTN} h-9 px-3`}>
                          {x.actions.refresh}
                        </button>
                      )}
                      {mayVoid && configured && canVoid({ status: r.status, refund_status: r.refundStatus }) && (
                        <button type="button" disabled={busy === r.id} onClick={() => voidIt(r.id)} className={`${OUTLINE_BTN} h-9 px-3 text-danger`}>
                          {x.actions.void}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
