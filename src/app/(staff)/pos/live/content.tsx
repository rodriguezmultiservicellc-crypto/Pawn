'use client'

import { Fragment, useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Barcode,
  Broadcast,
  ChatText,
  CheckCircle,
  Copy,
  PaperPlaneTilt,
  Warning,
  WhatsappLogo,
  X,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { en } from '@/lib/i18n/en'
import { es } from '@/lib/i18n/es'
import { liveShareMessage, sharePhoneDigits, smsHref, whatsappHref } from '@/lib/store/live-share'
import { formatMoney } from '@/lib/format/money'
import { absoluteTimestamp } from '@/lib/format/datetime'
import { ORDER_STATUS_TONE } from '@/components/store/order-status'
import type { LiveHoldRow } from '@/lib/store/live-orders'
import { holdLiveItemAction, lookupLiveItemAction, releaseLiveHoldAction, type LiveItem } from './actions'

const inputCls =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'

export default function LiveSaleContent({
  holds,
  holdHours,
  checkoutReady,
  shopName,
  storeUrl,
}: {
  holds: LiveHoldRow[]
  holdHours: number
  checkoutReady: boolean
  /** Signs the message sent from the shop's phone. */
  shopName: string
  /** The shop's online store (catalog), or null when it is not public. */
  storeUrl: string | null
}) {
  const { t } = useI18n()
  const l = t.liveSale
  const statuses = t.onlineOrders.statuses as Record<string, string>
  const errors = l.errors as Record<string, string>
  const router = useRouter()

  const [code, setCode] = useState('')
  const [item, setItem] = useState<LiveItem | null>(null)
  const [handle, setHandle] = useState('')
  const [price, setPrice] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const scanRef = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState<string | null>(null)
  // "Send" opens a row under the hold: the buyer's phone + Text / WhatsApp.
  const [sendingId, setSendingId] = useState<string | null>(null)
  const [sendPhone, setSendPhone] = useState('')

  // Paid holds show up without a reload while the live runs.
  useEffect(() => {
    const id = setInterval(() => router.refresh(), 20_000)
    return () => clearInterval(id)
  }, [router])

  const find = () => {
    const c = code.trim()
    if (!c) return
    setMsg(null)
    start(async () => {
      const r = await lookupLiveItemAction(c)
      if (!r.ok) {
        setItem(null)
        setMsg({ ok: false, text: errors.not_found })
        return
      }
      setItem(r.item)
      setPrice('')
      if (!r.item.available) {
        setMsg({ ok: false, text: r.item.reserved ? l.reserved : l.notAvailable.replace('{status}', r.item.status) })
      }
    })
  }

  const hold = (e: React.FormEvent) => {
    e.preventDefault()
    if (!item?.available) return
    setMsg(null)
    start(async () => {
      const r = await holdLiveItemAction({ itemId: item.id, handle, price })
      if (!r.ok) {
        setMsg({ ok: false, text: errors[r.error] ?? errors.generic })
        return
      }
      setMsg({
        ok: true,
        text: (r.joined ? l.joined : l.held).replace('{number}', r.orderNumber).replace('{handle}', r.handle),
      })
      setItem(null)
      setCode('')
      setHandle('')
      setPrice('')
      router.refresh()
      scanRef.current?.focus()
    })
  }

  const copy = async (row: LiveHoldRow) => {
    if (!row.link) return
    try {
      await navigator.clipboard.writeText(row.link)
      setCopied(row.id)
      setTimeout(() => setCopied((c) => (c === row.id ? null : c)), 2000)
    } catch {
      window.prompt(l.copyLink, row.link)
    }
  }

  const release = (row: LiveHoldRow) => {
    if (!window.confirm(l.releaseConfirm.replace('{number}', row.orderNumber).replace('{handle}', row.handle))) return
    start(async () => {
      await releaseLiveHoldAction(row.id)
      router.refresh()
    })
  }

  const waiting = holds.filter((h) => h.status === 'pending_payment')
  const rest = holds.filter((h) => h.status !== 'pending_payment')

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Broadcast size={28} className="text-gold" />
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{l.title}</h1>
          <p className="text-sm text-muted">{l.subtitle.replace('{hours}', String(holdHours))}</p>
        </div>
      </div>

      {!checkoutReady ? (
        <div className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-warning">
          <Warning size={16} /> {l.checkoutOff}{' '}
          <Link href="/settings/store" className="font-semibold text-blue hover:text-blue-2">
            {l.openStoreSettings}
          </Link>
        </div>
      ) : null}

      <form onSubmit={hold} className="space-y-4 rounded-xl border border-border bg-card p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <label className="block space-y-1 text-sm">
            <span className="font-semibold text-foreground">{l.scanLabel}</span>
            <div className="flex gap-2">
              <input
                ref={scanRef}
                autoFocus
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    find()
                  }
                }}
                placeholder={l.scanPlaceholder}
                className={`${inputCls} font-mono`}
              />
              <button
                type="button"
                onClick={find}
                disabled={pending || !code.trim()}
                className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-sm font-semibold text-foreground hover:border-blue disabled:opacity-50"
              >
                <Barcode size={16} /> {l.find}
              </button>
            </div>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-semibold text-foreground">{l.handleLabel}</span>
            <div className="flex items-center rounded-xl border border-border bg-card focus-within:border-blue">
              <span className="pl-3 text-muted">@</span>
              <input
                value={handle}
                onChange={(e) => setHandle(e.target.value.replace(/^@+/, ''))}
                placeholder={l.handlePlaceholder}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full rounded-xl bg-transparent px-2 py-2 text-sm text-foreground focus:outline-none"
              />
            </div>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-semibold text-foreground">{l.priceLabel}</span>
            <input
              type="number"
              step="0.01"
              min="0"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder={item?.listPrice != null ? item.listPrice.toFixed(2) : ''}
              className={`${inputCls} font-mono`}
            />
            <span className="block text-xs text-muted">{l.priceHelp}</span>
          </label>
        </div>

        {item ? (
          <div className="flex items-center gap-3 rounded-xl border border-border bg-background px-4 py-3 text-sm">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-foreground">{item.description}</p>
              <p className="font-mono text-xs text-muted">{item.sku}</p>
            </div>
            <span className="font-mono text-foreground">{item.listPrice != null ? formatMoney(item.listPrice) : '—'}</span>
            <button type="button" onClick={() => setItem(null)} className="text-muted hover:text-danger" aria-label={l.clear}>
              <X size={16} />
            </button>
          </div>
        ) : null}

        {msg ? (
          <p className={`flex items-center gap-2 text-sm ${msg.ok ? 'text-success' : 'text-danger'}`}>
            {msg.ok ? <CheckCircle size={16} weight="fill" /> : <Warning size={16} />} {msg.text}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={pending || !item?.available || !handle.trim() || !checkoutReady}
          className="inline-flex items-center gap-2 rounded-xl bg-gold px-6 py-3 text-sm font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
        >
          {pending ? l.holding : l.hold}
        </button>
      </form>

      {holdTable(l.waiting, waiting, l.emptyWaiting)}
      {holdTable(l.recent, rest, l.emptyRecent)}
    </div>
  )

  /** Phone + Text / WhatsApp: opens the shop phone's own app, message written (lib/store/live-share). */
  function sendRow(r: LiveHoldRow, link: string) {
    const digits = sharePhoneDigits(sendPhone)
    const body = liveShareMessage(
      {
        en: en.liveSale.shareMessage,
        es: es.liveSale.shareMessage,
        storeEn: en.liveSale.shareStoreLine,
        storeEs: es.liveSale.shareStoreLine,
      },
      { shop: shopName, number: r.orderNumber, total: formatMoney(r.total), link, store: storeUrl },
    )
    const btn =
      'inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-sm font-semibold'
    const off = 'pointer-events-none border-border text-muted opacity-50'
    return (
      <tr className="bg-background">
        <td colSpan={7} className="px-3 py-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block w-56">
              <span className="block text-xs font-semibold text-foreground">
                {l.sendPhone.replace('{handle}', r.handle)}
              </span>
              <input
                type="tel"
                inputMode="tel"
                autoComplete="off"
                autoFocus
                value={sendPhone}
                onChange={(e) => setSendPhone(e.target.value)}
                placeholder="(813) 555-0142"
                className={`${inputCls} mt-1`}
              />
            </label>
            <a
              href={digits ? smsHref(digits, body) : undefined}
              aria-disabled={!digits}
              className={`${btn} ${digits ? 'border-border text-foreground hover:border-blue' : off}`}
            >
              <ChatText size={16} /> {l.sendText}
            </a>
            <a
              href={digits ? whatsappHref(digits, body) : undefined}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={!digits}
              className={`${btn} ${digits ? 'border-border text-foreground hover:border-blue' : off}`}
            >
              <WhatsappLogo size={16} /> {l.sendWhatsapp}
            </a>
          </div>
          <p className="mt-2 text-xs text-muted">{l.sendHelp}</p>
          {sendPhone.trim() && !digits ? <p className="mt-1 text-xs text-danger">{l.sendBadPhone}</p> : null}
        </td>
      </tr>
    )
  }

  function holdTable(title: string, rows: LiveHoldRow[], empty: string) {
    return (
      <section className="rounded-xl border border-border bg-card">
        <h2 className="border-b border-border px-5 py-3 text-sm font-semibold text-foreground">{title}</h2>
        {rows.length === 0 ? (
          <p className="px-5 py-4 text-sm text-muted">{empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted">
                  <th className="px-3 py-2 font-semibold">{l.columns.order}</th>
                  <th className="px-3 py-2 font-semibold">{l.columns.buyer}</th>
                  <th className="px-3 py-2 font-semibold">{l.columns.items}</th>
                  <th className="px-3 py-2 text-right font-semibold">{l.columns.total}</th>
                  <th className="px-3 py-2 font-semibold">{l.columns.when}</th>
                  <th className="px-3 py-2 font-semibold">{l.columns.status}</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <Fragment key={r.id}>
                  <tr className="align-top">
                    <td className="px-3 py-2 font-mono">
                      {r.status === 'pending_payment' ? r.orderNumber : (
                        <Link href={`/pos/online-orders/${r.id}`} className="text-blue hover:text-blue-2">
                          {r.orderNumber}
                        </Link>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-semibold text-foreground">@{r.handle}</span>
                      {r.buyerName ? <span className="block text-xs text-muted">{r.buyerName}</span> : null}
                    </td>
                    <td className="px-3 py-2">
                      {r.items.map((i) => (
                        <span key={i.sku} className="block">
                          {i.description} <span className="font-mono text-xs text-muted">{i.sku}</span>
                        </span>
                      ))}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{formatMoney(r.total)}</td>
                    <td className="px-3 py-2 text-xs text-muted">
                      {r.status === 'pending_payment'
                        ? l.until.replace('{date}', absoluteTimestamp(r.expiresAt))
                        : absoluteTimestamp(r.paidAt ?? r.createdAt)}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`inline-block rounded-full border px-2 py-0.5 text-xs ${ORDER_STATUS_TONE[r.status] ?? ''}`}>
                        {r.inCheckout ? l.paying : statuses[r.status] ?? r.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right">
                      {r.status === 'pending_payment' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => copy(r)}
                            disabled={!r.link}
                            className="inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-blue disabled:opacity-50"
                          >
                            <Copy size={14} /> {copied === r.id ? l.copied : l.copyLink}
                          </button>{' '}
                          <button
                            type="button"
                            onClick={() => {
                              setSendingId(sendingId === r.id ? null : r.id)
                              setSendPhone('')
                            }}
                            disabled={!r.link}
                            aria-expanded={sendingId === r.id}
                            className="inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-blue disabled:opacity-50"
                          >
                            <PaperPlaneTilt size={14} /> {l.send}
                          </button>{' '}
                          <button
                            type="button"
                            onClick={() => release(r)}
                            disabled={pending || r.inCheckout}
                            className="inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-semibold text-danger hover:border-danger disabled:opacity-50"
                          >
                            {l.release}
                          </button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                  {sendingId === r.id && r.link && r.status === 'pending_payment' ? sendRow(r, r.link) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    )
  }
}
