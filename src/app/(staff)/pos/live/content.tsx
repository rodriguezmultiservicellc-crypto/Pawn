'use client'

import { Fragment, useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Bank,
  Barcode,
  Broadcast,
  CalendarCheck,
  ChatText,
  CheckCircle,
  Copy,
  PaperPlaneTilt,
  Warning,
  Plus,
  WhatsappLogo,
  X,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { holdLayawayOk, livePayLinkMessage, sharePhoneDigits, smsHref, whatsappHref } from '@/lib/store/live-share'
import { formatMoney } from '@/lib/format/money'
import { absoluteTimestamp } from '@/lib/format/datetime'
import { ORDER_STATUS_TONE } from '@/components/store/order-status'
import type { LiveHoldRow } from '@/lib/store/live-orders'
import CustomerPicker, { type CustomerPickerHandle } from '@/components/customers/CustomerPicker'
import QuickCustomerModal from '@/components/customers/QuickCustomerModal'
import type { PickerCustomerResult } from '@/lib/customers/picker-search'
import { LayawayScheduleDialog, type LayawayScheduleSubmit } from '@/components/pos/LayawayScheduleDialog'
import { Footer, Modal } from '@/components/pos/Modal'
import type { LayawayTerm } from '@/lib/pos/layaway-terms'
import { quoteSaleTax, type TaxRate } from '@/lib/pos/sales-tax'
import {
  holdLiveItemAction,
  liveToLayawayAction,
  lookupLiveItemAction,
  releaseLiveHoldAction,
  textLivePayLinkAction,
  zelleReceivedAction,
  type LiveItem,
} from './actions'
import type { PaymentType } from '@/lib/pos/payment-types'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

const inputCls =
  'w-full rounded-xl border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none'

export default function LiveSaleContent({
  holds,
  holdHours,
  checkoutReady,
  share,
  layawayTerms,
  paymentTypes,
  canEditLayawayTerms,
  timezone,
  taxRates,
}: {
  holds: LiveHoldRow[]
  holdHours: number
  checkoutReady: boolean
  /** What the pay-link message says about the shop: name, store link, Zelle
   *  (patches/0170), default layaway term (loadLiveShareShop). */
  share: { shopName: string; storeUrl: string | null; zelleOn: boolean; term: { downPct: string; days: number } | null }
  /** Active saved layaway terms (a hold may become a layaway, patches/0170). */
  layawayTerms: LayawayTerm[]
  canEditLayawayTerms: boolean
  /** The shop's active payment types (patches/0196): the layaway down payment. */
  paymentTypes: PaymentType[]
  timezone: string
  /** The shop's active tax lines: the layaway total is shown with its tax. */
  taxRates: TaxRate[]
}) {
  const timeZone = useShopTimeZone()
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
  // Twilio send (patches/0199): the buyer's yes must be ticked each time.
  const [buyerAsked, setBuyerAsked] = useState(false)
  const [textMsg, setTextMsg] = useState<{ ok: boolean; text: string } | null>(null)
  // "Layaway": pick the customer, then the terms (LayawayScheduleDialog).
  const [layawayFor, setLayawayFor] = useState<LiveHoldRow | null>(null)
  const [layawayCustomer, setLayawayCustomer] = useState<PickerCustomerResult | null>(null)
  const [layawayStep, setLayawayStep] = useState<'customer' | 'terms'>('customer')
  // A winner not on file yet: added right here (the same quick form as New sale).
  const [addingCustomer, setAddingCustomer] = useState(false)
  const layawayPickerRef = useRef<CustomerPickerHandle>(null)
  const finishErrors = l.finishErrors as Record<string, string>
  const posErrors = t.pos.errors as Record<string, string>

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
      const r = await releaseLiveHoldAction(row.id)
      // Refused when the buyer's card page could not be closed at Stripe
      // first (it may be paid, or Stripe did not answer): the pieces stay held.
      if (r && r.ok === false) setMsg({ ok: false, text: l.releaseRefused.replace('{number}', row.orderNumber) })
      router.refresh()
    })
  }

  const zelleReceived = (row: LiveHoldRow) => {
    if (!row.buyerReady) {
      setMsg({ ok: false, text: l.zelleNeedsBuyer })
      return
    }
    const ref = window.prompt(
      l.zelleReceivedPrompt.replace('{total}', formatMoney(row.total)).replace('{number}', row.orderNumber),
      '',
    )
    if (ref === null) return
    setMsg(null)
    start(async () => {
      const r = await zelleReceivedAction(row.id, ref)
      setMsg(r.ok ? { ok: true, text: l.zelleDone.replace('{number}', row.orderNumber) } : { ok: false, text: finishErrors[r.error] ?? finishErrors.generic })
      router.refresh()
    })
  }

  const openLayaway = (row: LiveHoldRow) => {
    setMsg(null)
    setLayawayFor(row)
    setLayawayCustomer(null)
    setLayawayStep('customer')
  }

  const submitLayaway = async (p: LayawayScheduleSubmit): Promise<{ error?: string; ok?: boolean }> => {
    if (!layawayFor || !layawayCustomer) return { error: finishErrors.generic }
    const r = await liveToLayawayAction({
      orderId: layawayFor.id,
      customerId: layawayCustomer.id,
      schedule_kind: p.schedule_kind,
      down_payment: p.down_payment,
      down_payment_method: (p.down_tenders ? 'cash' : p.down_payment_method) as 'cash' | 'card' | 'check' | 'transfer' | 'other',
      down_tenders: p.down_tenders,
      first_payment_due: p.first_payment_due,
      final_due_date: p.final_due_date,
      cancellation_fee_pct: p.cancellation_fee_pct,
      layaway_term_id: p.layaway_term_id,
      tracking_number: p.tracking_number,
    })
    if (!r.ok) return { error: finishErrors[r.error] ?? posErrors[r.error] ?? finishErrors.generic }
    setLayawayFor(null)
    router.push(`/pos/layaways/${r.layawayId}?print=1`)
    return { ok: true }
  }

  /** The hold's total as a layaway: the held prices with the shop's tax (sales_tax_quote mirror). */
  const layawayTotalOf = (row: LiveHoldRow) => {
    const subtotal = row.items.reduce((a, i) => a + i.price, 0)
    const tax = quoteSaleTax(row.items.map((i) => ({ quantity: 1, lineTotal: i.price })), 0, taxRates).tax
    return Math.round((subtotal + tax) * 100) / 100
  }

  const layawayOk = (row: LiveHoldRow) => holdLayawayOk(row.items)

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

      {layawayFor && layawayStep === 'customer' ? (
        <Modal title={l.layawayCustomerTitle.replace('{handle}', layawayFor.handle)} onClose={() => setLayawayFor(null)}>
          <p className="mb-3 text-sm text-muted">{l.layawayCustomerHelp}</p>
          <CustomerPicker
            ref={layawayPickerRef}
            name="customer_id"
            required
            alertKind="layaway"
            autoFocus
            initialCustomer={layawayCustomer}
            onChange={setLayawayCustomer}
            trailing={
              <button
                type="button"
                onClick={() => setAddingCustomer(true)}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-border px-3 py-2 text-sm font-semibold text-foreground hover:border-blue"
              >
                <Plus size={14} weight="bold" /> {l.newCustomer}
              </button>
            }
          />
          <QuickCustomerModal
            open={addingCustomer}
            onClose={() => setAddingCustomer(false)}
            // A layaway needs no address (Eddy, 2026-12-14).
            addressRequired={false}
            onCreated={(cust) => {
              layawayPickerRef.current?.set(cust)
              setLayawayCustomer(cust)
            }}
          />
          <Footer>
            <button
              type="button"
              onClick={() => setLayawayFor(null)}
              className="rounded-xl border border-border px-4 py-2 text-sm font-semibold text-foreground hover:bg-background"
            >
              {l.layawayCancel}
            </button>
            <button
              type="button"
              disabled={!layawayCustomer}
              onClick={() => setLayawayStep('terms')}
              className="rounded-xl bg-gold px-4 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              {l.layawayNext}
            </button>
          </Footer>
        </Modal>
      ) : null}

      {layawayFor && layawayStep === 'terms' && layawayCustomer ? (
        <LayawayScheduleDialog
          customerId={layawayCustomer.id}
          total={layawayTotalOf(layawayFor)}
          terms={layawayTerms}
          canEditTerms={canEditLayawayTerms}
          timezone={timezone}
          onClose={() => setLayawayFor(null)}
          onSubmit={submitLayaway}
          paymentTypes={paymentTypes}
          allowTenders
        />
      ) : null}
    </div>
  )

  /** Send by Sol Jewelry Suite's Twilio (patches/0199): only with the buyer's yes recorded. */
  function textByTwilio(r: LiveHoldRow) {
    setTextMsg(null)
    start(async () => {
      const res = await textLivePayLinkAction(r.id, sendPhone, buyerAsked)
      setTextMsg(res.ok ? { ok: true, text: l.textSent } : { ok: false, text: l.textErrors[res.error] })
      if (res.ok) setBuyerAsked(false)
    })
  }

  /**
   * Phone + "Send text" (Sol Jewelry Suite's Twilio, after the buyer's yes is ticked)
   * or Text / WhatsApp on this device's own app. The message is the same
   * either way (livePayLinkMessage, lib/store/live-share).
   */
  function sendRow(r: LiveHoldRow, link: string) {
    const digits = sharePhoneDigits(sendPhone)
    const body = livePayLinkMessage({
      shopName: share.shopName,
      orderNumber: r.orderNumber,
      total: formatMoney(r.total),
      link,
      zelleOn: share.zelleOn,
      layawayOk: layawayOk(r),
      term: share.term,
      storeUrl: share.storeUrl,
    })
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
            <button
              type="button"
              onClick={() => textByTwilio(r)}
              disabled={!digits || !buyerAsked || pending}
              className="inline-flex items-center gap-1 rounded-xl bg-gold px-3 py-2 text-sm font-bold text-navy hover:bg-gold-2 disabled:opacity-50"
            >
              <PaperPlaneTilt size={16} /> {pending ? l.textSending : l.textSend}
            </button>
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
          <label className="mt-3 flex max-w-3xl items-start gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={buyerAsked}
              onChange={(e) => setBuyerAsked(e.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span>{l.textConsent}</span>
          </label>
          {textMsg ? (
            <p role="status" className={`mt-2 text-sm ${textMsg.ok ? 'text-success' : 'text-danger'}`}>
              {textMsg.text}
            </p>
          ) : null}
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
                        ? l.until.replace('{date}', absoluteTimestamp(r.expiresAt, timeZone))
                        : absoluteTimestamp(r.paidAt ?? r.createdAt, timeZone)}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`inline-block rounded-full border px-2 py-0.5 text-xs ${ORDER_STATUS_TONE[r.status] ?? ''}`}>
                        {r.inCheckout ? l.paying : statuses[r.status] ?? r.status}
                      </span>
                      {r.status === 'pending_payment' && r.paymentChoice === 'zelle' && !r.inCheckout ? (
                        <span className="mt-1 block text-xs font-semibold text-info">{l.zelleChosen}</span>
                      ) : null}
                      {r.layaway ? (
                        <Link href={`/pos/layaways/${r.layaway.id}`} className="mt-1 block text-xs font-semibold text-blue hover:text-blue-2">
                          {l.movedToLayaway.replace('{number}', r.layaway.number)}
                        </Link>
                      ) : null}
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
                              setBuyerAsked(false)
                              setTextMsg(null)
                            }}
                            disabled={!r.link}
                            aria-expanded={sendingId === r.id}
                            className="inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-blue disabled:opacity-50"
                          >
                            <PaperPlaneTilt size={14} /> {l.send}
                          </button>{' '}
                          {share.zelleOn ? (
                            <>
                              <button
                                type="button"
                                onClick={() => zelleReceived(r)}
                                disabled={pending || r.inCheckout}
                                title={r.buyerReady ? undefined : l.zelleNeedsBuyer}
                                className="inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-blue disabled:opacity-50"
                              >
                                <Bank size={14} /> {l.zelleReceived}
                              </button>{' '}
                            </>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => openLayaway(r)}
                            disabled={pending || r.inCheckout || !layawayOk(r)}
                            title={layawayOk(r) ? undefined : l.toLayawayNotAllowed}
                            className="inline-flex items-center gap-1 rounded-xl border border-border px-2 py-1 text-xs font-semibold text-foreground hover:border-blue disabled:opacity-50"
                          >
                            <CalendarCheck size={14} /> {l.toLayaway}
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
