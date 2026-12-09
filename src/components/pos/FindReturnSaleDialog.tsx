'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MagnifyingGlass } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { useShopTimeZone } from '@/lib/format/shop-time-context'
import { shopDate } from '@/lib/format/datetime'
import { findReturnableSalesAction, type ReturnableSale } from '@/app/(staff)/pos/sales/new/return-find-actions'
import { Modal } from './Modal'

/**
 * New sale → Return (Eddy, 2026-12-09): find the original sale by its number
 * or the customer, then open its return screen. Only sales that can still be
 * returned are listed; one the person may not return (a layaway needs the
 * cancel permission) is shown but not clickable.
 */
export function FindReturnSaleDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const tf = t.pos.returnFind
  const router = useRouter()
  const timeZone = useShopTimeZone()
  const [q, setQ] = useState('')
  // Date range, the shop's days (Eddy, 2026-12-09); either end may be empty.
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [rows, setRows] = useState<ReturnableSale[] | null>(null)
  const [more, setMore] = useState(false)
  // 20 first; "Show more" adds 50 (Eddy, 2026-12-09: "it should have populated more").
  const [limit, setLimit] = useState(PAGE_FIRST)
  const [loading, setLoading] = useState(false)
  const seq = useRef(0)

  // Search as the clerk types, the newest answer wins. Empty = the most recent
  // sales (a walk-in cash sale has no customer to search by).
  useEffect(() => {
    const term = q.trim()
    const n = ++seq.current
    const timer = setTimeout(() => {
      setLoading(true)
      findReturnableSalesAction(term, { from, to }, limit).then((found) => {
        if (n !== seq.current) return
        setRows(found.sales)
        setMore(found.more)
        setLoading(false)
      })
    }, term && limit === PAGE_FIRST ? 250 : 0)
    return () => clearTimeout(timer)
  }, [q, from, to, limit])
  const shown = rows
  const dated = Boolean(from || to)
  // The old list goes while the new search runs: never click a stale row.
  const change = (set: (v: string) => void) => (v: string) => {
    set(v)
    setRows(null)
    setMore(false)
    setLimit(PAGE_FIRST)
  }

  return (
    <Modal title={tf.title} onClose={onClose} size="lg">
      <div className="space-y-3">
        <p className="text-sm text-text-secondary">{tf.help}</p>
        <div className="relative">
          <MagnifyingGlass size={16} weight="bold" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            autoFocus
            type="search"
            value={q}
            onChange={(e) => change(setQ)(e.target.value)}
            placeholder={tf.placeholder}
            aria-label={tf.placeholder}
            className="block h-12 w-full rounded-xl border-2 border-border bg-background pl-9 pr-3 text-sm text-foreground outline-none focus:border-blue"
          />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-semibold text-text-secondary">
            {tf.from}
            <input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => change(setFrom)(e.target.value)}
              className="mt-1 block h-10 rounded-xl border border-border bg-background px-3 font-mono text-sm text-foreground outline-none focus:border-blue"
            />
          </label>
          <label className="text-xs font-semibold text-text-secondary">
            {tf.to}
            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => change(setTo)(e.target.value)}
              className="mt-1 block h-10 rounded-xl border border-border bg-background px-3 font-mono text-sm text-foreground outline-none focus:border-blue"
            />
          </label>
          {dated ? (
            <button
              type="button"
              onClick={() => {
                change(setFrom)('')
                setTo('')
              }}
              className="h-10 text-sm font-semibold text-blue hover:underline"
            >
              {tf.clearDates}
            </button>
          ) : null}
        </div>
        {loading && shown == null ? <p className="text-sm text-muted">{tf.searching}</p> : null}
        {!q.trim() && shown && shown.length > 0 ? (
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{dated ? tf.inDates : tf.recent}</p>
        ) : null}
        {shown && shown.length === 0 ? <p className="text-sm text-muted">{tf.none}</p> : null}
        {shown && shown.length > 0 ? (
          <ul className="max-h-[50dvh] divide-y divide-border overflow-y-auto rounded-md border border-border">
            {shown.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={!s.allowed}
                  onClick={() => router.push(`/pos/returns/new?sale=${s.id}`)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-background disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="min-w-0">
                    <span className="font-mono font-semibold text-foreground">{s.saleNumber}</span>
                    {s.lightspeed ? <span className="ml-2 rounded bg-background px-1.5 py-0.5 text-xs font-semibold text-text-secondary">{tf.lightspeed}</span> : null}
                    {s.kind === 'layaway' ? <span className="ml-2 rounded bg-blue/10 px-1.5 py-0.5 text-xs font-semibold text-blue">{tf.layaway}</span> : null}
                    {s.status === 'partial_returned' ? <span className="ml-2 text-xs text-warning">{tf.partlyReturned}</span> : null}
                    <span className="block truncate text-text-secondary">
                      {s.customer ?? tf.noCustomer} · {shopDate(s.at, timeZone)}
                      {!s.allowed ? ` · ${tf.notAllowed}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono font-semibold text-foreground">{fmtMoney(s.total)}</span>
                </button>
              </li>
            ))}
            {more ? (
              <li>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setLimit((l) => l + PAGE_MORE)}
                  className="w-full px-3 py-2.5 text-center text-sm font-semibold text-blue hover:bg-background disabled:opacity-50"
                >
                  {loading ? tf.searching : tf.showMore}
                </button>
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>
    </Modal>
  )
}

const PAGE_FIRST = 20
const PAGE_MORE = 50

function fmtMoney(v: number): string {
  if (!isFinite(v)) return '—'
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
}
