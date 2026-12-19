'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useI18n } from '@/lib/i18n/context'
import { INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import CustomerPicker from '@/components/customers/CustomerPicker'
import {
  EMPTY_ADDRESS,
  addressComplete,
  cleanAddress,
  markupVerdict,
  moneyToCents,
  toOunces,
  type BoxPreset,
  type LabelAddress,
  type RateView,
} from '@/lib/shipping/labels'
import { useLabelError } from '@/components/shipping/useLabelError'
import { buyLabelAction, customerShipToAction, getRatesAction, labelFileAction, ringUpLabelAction } from '../actions'

type Step = 'form' | 'rates' | 'bought'

const SPAN: Record<number, string> = { 1: 'sm:col-span-1', 2: 'sm:col-span-2', 3: 'sm:col-span-3', 4: 'sm:col-span-4' }

export default function NewLabelForm({
  from: shopFrom,
  boxes,
  defaultMarkupCents,
  canGoBelow,
  canRingUp,
  configured,
  testMode,
}: {
  from: LabelAddress
  boxes: BoxPreset[]
  defaultMarkupCents: number
  canGoBelow: boolean
  canRingUp: boolean
  configured: boolean
  testMode: boolean
}) {
  const { t } = useI18n()
  const x = t.shippingLabels
  const router = useRouter()
  const errorText = useLabelError()
  const [pending, start] = useTransition()

  const [customerId, setCustomerId] = useState<string | null>(null)
  const [to, setTo] = useState<LabelAddress>(EMPTY_ADDRESS)
  const [from, setFrom] = useState<LabelAddress>(shopFrom)
  const [editFrom, setEditFrom] = useState(!addressComplete(shopFrom))
  const [lb, setLb] = useState('')
  const [oz, setOz] = useState('')
  const [box, setBox] = useState('')
  const [dims, setDims] = useState({ length: '', width: '', height: '' })

  const [step, setStep] = useState<Step>('form')
  const [labelId, setLabelId] = useState<string | null>(null)
  const [rates, setRates] = useState<RateView[]>([])
  const [notes, setNotes] = useState<string[]>([])
  const [rateId, setRateId] = useState<string | null>(null)
  const [markup, setMarkup] = useState((defaultMarkupCents / 100).toFixed(2))
  const [tracking, setTracking] = useState('')
  const [error, setError] = useState<string | null>(null)

  const weightOz = toOunces(lb, oz)
  const markupCents = moneyToCents(markup)
  const markupState = markupVerdict(markupCents, defaultMarkupCents, canGoBelow)
  const chosen = rates.find((r) => r.id === rateId) ?? null
  const totalCents = chosen && markupCents != null && markupCents >= 0 ? chosen.costCents + markupCents : null

  // What still stops "Get rates" (said next to the grey button).
  const missing = !customerId
    ? x.new.needCustomer
    : !addressComplete(cleanAddress(to))
      ? x.new.needShipTo
      : !addressComplete(cleanAddress(from))
        ? x.new.needShipFrom
        : !(weightOz > 0)
          ? x.new.needWeight
          : null

  function pickCustomer(id: string | null) {
    setCustomerId(id)
    setStep('form')
    if (!id) return
    start(async () => {
      const r = await customerShipToAction(id)
      if (r.ok) setTo(r.address)
      else setError(errorText(r))
    })
  }

  function pickBox(name: string) {
    setBox(name)
    const b = boxes.find((v) => v.name === name)
    setDims(b ? { length: String(b.length), width: String(b.width), height: String(b.height) } : { length: '', width: '', height: '' })
  }

  function getRates() {
    if (!customerId || missing) return
    setError(null)
    start(async () => {
      const r = await getRatesAction({
        customerId,
        from: cleanAddress(from),
        to: cleanAddress(to),
        weightOz,
        length: dims.length ? Number(dims.length) : null,
        width: dims.width ? Number(dims.width) : null,
        height: dims.height ? Number(dims.height) : null,
      })
      if (!r.ok) return setError(errorText(r))
      setLabelId(r.labelId)
      setRates(r.rates)
      setNotes(r.messages)
      setRateId(r.rates[0]?.id ?? null)
      setStep('rates')
    })
  }

  function buy() {
    if (!labelId || !rateId || markupState !== 'ok') return
    setError(null)
    start(async () => {
      const r = await buyLabelAction({ labelId, rateId, markup })
      if (!r.ok) return setError(errorText(r))
      setTracking(r.trackingCode)
      setStep('bought')
    })
  }

  function print() {
    if (!labelId) return
    start(async () => {
      const r = await labelFileAction(labelId)
      if (!r.ok) return setError(errorText(r))
      window.open(r.url, '_blank', 'noopener')
    })
  }

  function ringUp() {
    if (!labelId) return
    start(async () => {
      const r = await ringUpLabelAction(labelId)
      if (!r.ok) return setError(errorText(r))
      router.push(`/pos/sales/${r.saleId}`)
    })
  }

  const addressFields = (a: LabelAddress, set: (v: LabelAddress) => void, prefix: string, withEmail: boolean) => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
      {(
        [
          ['name', 3],
          ['company', 3],
          ['street1', 4],
          ['street2', 2],
          ['city', 3],
          ['state', 1],
          ['zip', 2],
          ['phone', 3],
          ...(withEmail ? ([['email', 3]] as const) : []),
        ] as ReadonlyArray<readonly [keyof LabelAddress, number]>
      ).map(([k, span]) => (
        <label key={k} className={`block text-sm ${SPAN[span]}`}>
          <span className={LABEL}>{x.address[k]}</span>
          <input
            id={`${prefix}_${k}`}
            className={INPUT}
            value={a[k]}
            maxLength={k === 'state' ? 2 : k === 'zip' ? 10 : 100}
            autoComplete="off"
            onChange={(e) => {
              set({ ...a, [k]: k === 'state' ? e.target.value.toUpperCase() : e.target.value })
              setStep('form')
            }}
          />
        </label>
      ))}
    </div>
  )

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">{x.new.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-text-secondary">{x.new.subtitle}</p>
        </div>
        <Link href="/pos/labels" className={OUTLINE_BTN}>
          {x.title}
        </Link>
      </header>

      {!configured && <p className="rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm text-foreground">{x.errors.not_configured}</p>}
      {testMode && <p className="rounded-xl border border-info/40 bg-info/10 px-4 py-3 text-sm text-foreground">{x.testMode}</p>}
      {error && (
        <p role="alert" className="rounded-xl border border-danger/50 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}

      {step === 'bought' ? (
        <section className="space-y-4 rounded-xl border border-success/50 bg-card p-5">
          <h2 className="text-lg font-bold text-foreground">{x.new.boughtTitle}</h2>
          <p className="text-sm text-text-secondary">
            {x.new.trackingIs} <span className="font-mono text-foreground">{tracking}</span>
          </p>
          {totalCents != null && (
            <p className="text-sm text-text-secondary">
              {x.new.customerPays} <span className="font-mono font-bold text-foreground">{formatMoney(totalCents / 100)}</span>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={print} disabled={pending} className={`${OUTLINE_BTN}`}>
              {x.actions.print}
            </button>
            {canRingUp && totalCents != null && totalCents > 0 && (
              <button type="button" onClick={ringUp} disabled={pending} className={`${PRIMARY_BTN} h-11`}>
                {x.actions.ringUp}
              </button>
            )}
            <button type="button" onClick={() => window.location.assign('/pos/labels/new')} disabled={pending} className={OUTLINE_BTN}>
              {x.new.another}
            </button>
          </div>
          {!canRingUp && <p className="text-xs text-muted">{x.new.ringUpLater}</p>}
        </section>
      ) : (
        <>
          <section className="space-y-3 rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-bold text-foreground">{x.new.customer}</h2>
            <CustomerPicker name="customer_id" required alertKind="sale" onChange={(c) => pickCustomer(c?.id ?? null)} />
          </section>

          <section className="space-y-3 rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-bold text-foreground">{x.new.shipTo}</h2>
            {addressFields(to, setTo, 'to', true)}
          </section>

          <section className="space-y-3 rounded-xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-foreground">{x.new.shipFrom}</h2>
              {!editFrom && (
                <button type="button" onClick={() => setEditFrom(true)} className={`${OUTLINE_BTN} h-9 px-3`}>
                  {x.new.change}
                </button>
              )}
            </div>
            {editFrom ? (
              addressFields(from, setFrom, 'from', false)
            ) : (
              <p className="text-sm text-text-secondary">
                {[from.company || from.name, from.street1, from.street2, `${from.city}, ${from.state} ${from.zip}`].filter(Boolean).join(' · ')}
              </p>
            )}
          </section>

          <section className="space-y-3 rounded-xl border border-border bg-card p-5">
            <h2 className="text-base font-bold text-foreground">{x.new.package}</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
              <label className="block text-sm">
                <span className={LABEL}>{x.new.lb}</span>
                <input className={INPUT} inputMode="decimal" value={lb} onChange={(e) => { setLb(e.target.value); setStep('form') }} />
              </label>
              <label className="block text-sm">
                <span className={LABEL}>{x.new.oz}</span>
                <input className={INPUT} inputMode="decimal" value={oz} onChange={(e) => { setOz(e.target.value); setStep('form') }} />
              </label>
              {boxes.length > 0 && (
                <label className="col-span-2 block text-sm">
                  <span className={LABEL}>{x.new.box}</span>
                  <select className={INPUT} value={box} onChange={(e) => { pickBox(e.target.value); setStep('form') }}>
                    <option value="">{x.new.noBox}</option>
                    {boxes.map((b) => (
                      <option key={b.name} value={b.name}>
                        {b.name} ({b.length} × {b.width} × {b.height})
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="grid grid-cols-3 gap-3 sm:max-w-md">
              {(['length', 'width', 'height'] as const).map((k) => (
                <label key={k} className="block text-sm">
                  <span className={LABEL}>{x.new[k]}</span>
                  <input
                    className={INPUT}
                    inputMode="decimal"
                    value={dims[k]}
                    onChange={(e) => {
                      setDims({ ...dims, [k]: e.target.value })
                      setBox('')
                      setStep('form')
                    }}
                  />
                </label>
              ))}
            </div>
            <p className="text-xs text-muted">{x.new.sizesHint}</p>
          </section>

          {step === 'form' && (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={getRates} disabled={pending || !!missing || !configured} className={`${PRIMARY_BTN} h-11`}>
                {pending ? x.new.working : x.new.getRates}
              </button>
              {missing && <span className="text-sm text-text-secondary">{missing}</span>}
            </div>
          )}

          {step === 'rates' && (
            <section className="space-y-4 rounded-xl border border-border bg-card p-5">
              <h2 className="text-base font-bold text-foreground">{x.new.rates}</h2>
              {notes.length > 0 && <p className="text-xs text-muted">{notes.join(' · ')}</p>}
              <fieldset className="space-y-2">
                <legend className="sr-only">{x.new.rates}</legend>
                {rates.map((r) => (
                  <label key={r.id} className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${rateId === r.id ? 'border-blue bg-blue/5' : 'border-border'}`}>
                    <span className="flex items-center gap-3">
                      <input type="radio" name="rate" checked={rateId === r.id} onChange={() => setRateId(r.id)} />
                      <span>
                        <span className="font-semibold text-foreground">{r.carrier} {r.service}</span>
                        {r.deliveryDays != null && <span className="block text-xs text-muted">{x.new.days.replace('{n}', String(r.deliveryDays))}</span>}
                      </span>
                    </span>
                    <span className="font-mono">{formatMoney(r.costCents / 100)}</span>
                  </label>
                ))}
              </fieldset>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block text-sm">
                  <span className={LABEL}>{x.new.markup}</span>
                  <input className={INPUT} inputMode="decimal" value={markup} onChange={(e) => setMarkup(e.target.value)} />
                  <span className={`mt-1 block text-xs ${markupState === 'ok' ? 'text-muted' : 'text-danger'}`}>
                    {markupState === 'below_default'
                      ? x.errors.markup_below_default
                      : markupState === 'invalid'
                        ? x.errors.markup_invalid
                        : x.new.markupHint.replace('{amount}', formatMoney(defaultMarkupCents / 100))}
                  </span>
                </label>
                <div className="text-sm sm:col-span-2">
                  <span className={LABEL}>{x.new.total}</span>
                  <div className="font-mono text-2xl font-bold text-foreground">{totalCents == null ? '—' : formatMoney(totalCents / 100)}</div>
                  <span className="text-xs text-muted">{x.new.noTax}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={buy} disabled={pending || !rateId || markupState !== 'ok'} className={`${PRIMARY_BTN} h-11`}>
                  {pending ? x.new.working : x.new.buy}
                </button>
                <button type="button" onClick={() => setStep('form')} disabled={pending} className={OUTLINE_BTN}>
                  {x.new.back}
                </button>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}
