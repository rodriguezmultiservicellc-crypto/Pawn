'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Printer, Truck } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { PhotoStrip, type StripPhoto } from '@/components/uploads/PhotoStrip'
import { fmtGramsChange, gramsChange, parseGrams } from '@/lib/repair/item-weights'
import { parseMoney, sendoutDue, startWeight, type SendoutBackOutcome, type SendoutCloseKind, type SendoutStatus } from '@/lib/repair/sendout'
import type { SendoutView, WorkshopView } from '@/lib/repair/sendout-server'
import { partnerCanReceive } from '@/lib/repair/partners'
import { approvePartnerQuoteAction } from '@/app/(staff)/repair/partner-actions'
import { usePartnerError } from '@/components/repair/partner-error'
import {
  closeSendoutAction,
  receiveSendoutAction,
  sendOutAction,
  updateSendoutAction,
  type SendoutResult,
} from '@/app/(staff)/repair/sendout-actions'

export type WorkshopLineItem = {
  id: string
  line_index: number
  title: string
  work_needed: string | null
  weight_grams: number | null
  received_weight_grams: number | null
}

/** Statuses a ticket can no longer send anything out from (the database
 *  refuses them too: repair_sendout_ticket_status). */
const CLOSED: ReadonlyArray<string> = ['tech_qa', 'ready', 'picked_up', 'abandoned', 'voided']

/**
 * The ticket's Workshop card (patches/0331): what went to an outside
 * workshop, and the forms to send out, change the quote / date, receive back
 * and close. Shown only with 'repair.send_out'.
 */
export function WorkshopPanel({
  ticketId,
  tenantId,
  ticketStatus,
  lineItems,
  sendouts,
  workshops,
  today,
  canManage,
}: {
  ticketId: string
  tenantId: string
  ticketStatus: string
  lineItems: WorkshopLineItem[]
  sendouts: SendoutView[]
  workshops: WorkshopView[]
  today: string
  canManage: boolean
}) {
  const { t } = useI18n()
  const x = t.sendout
  const [sending, setSending] = useState<{ previousId: string | null; itemIds: string[] } | null>(null)
  const [justSent, setJustSent] = useState<{ id: string; number: string } | null>(null)

  const outItemIds = useMemo(
    () => new Set(sendouts.filter((s) => s.status === 'out').flatMap((s) => s.items.map((i) => i.lineItemId))),
    [sendouts],
  )
  const canSend = !CLOSED.includes(ticketStatus) && lineItems.some((li) => !outItemIds.has(li.id))
  const activeWorkshops = workshops.filter((w) => w.isActive)

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold text-foreground">
          <Truck size={18} weight="bold" className="text-text-secondary" />
          {x.cardTitle}
        </h2>
        {canSend && !sending ? (
          <button type="button" onClick={() => setSending({ previousId: null, itemIds: [] })} className={OUTLINE_BTN}>
            {x.sendBtn}
          </button>
        ) : null}
      </div>
      {sendouts.length === 0 && !sending ? <p className="mt-2 text-sm text-text-secondary">{x.none}</p> : null}

      {justSent ? (
        <div role="status" className="mt-3 flex flex-wrap items-center gap-3 rounded-md border border-success/40 bg-success/5 px-3 py-2 text-sm">
          <span className="font-semibold text-success">{x.sentOk.replace('{n}', justSent.number)}</span>
          <a href={`/api/print/repair-sendout/${justSent.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-blue hover:underline">
            <Printer size={14} />
            {x.printSlip}
          </a>
        </div>
      ) : null}

      {sending ? (
        <SendForm
          ticketId={ticketId}
          tenantId={tenantId}
          lineItems={lineItems.filter((li) => !outItemIds.has(li.id))}
          workshops={activeWorkshops}
          previousId={sending.previousId}
          preselected={sending.itemIds}
          onCancel={() => setSending(null)}
          onSent={(r) => {
            setSending(null)
            setJustSent(r)
          }}
        />
      ) : null}

      <div className="mt-3 space-y-3">
        {sendouts.map((s) => (
          <SendoutRow
            key={s.id}
            sendout={s}
            ticketId={ticketId}
            tenantId={tenantId}
            today={today}
            canManage={canManage}
            canSendAgain={canSend && !sending && !sendouts.some((o) => o.previousId === s.id)}
            onSendAgain={() => setSending({ previousId: s.id, itemIds: s.items.map((i) => i.lineItemId) })}
          />
        ))}
      </div>
    </section>
  )
}

function useSendoutError() {
  const { t } = useI18n()
  return (r: Extract<SendoutResult, { ok: false }>) => {
    const text = (t.sendout.errors as Record<string, string>)[r.error] ?? t.sendout.errors.failed
    return r.item ? text.replace('{n}', String(r.item)) : text.replace(' {n}', '').replace('{n}', '')
  }
}

function SendForm({
  ticketId,
  tenantId,
  lineItems,
  workshops,
  previousId,
  preselected,
  onCancel,
  onSent,
}: {
  ticketId: string
  tenantId: string
  lineItems: WorkshopLineItem[]
  workshops: WorkshopView[]
  previousId: string | null
  preselected: string[]
  onCancel: () => void
  onSent: (r: { id: string; number: string }) => void
}) {
  const { t } = useI18n()
  const x = t.sendout
  const router = useRouter()
  const errorText = useSendoutError()
  const [pending, start] = useTransition()
  const [vendorId, setVendorId] = useState(workshops.length === 1 ? workshops[0].id : '')
  const [picked, setPicked] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {}
    for (const li of lineItems) {
      if (preselected.length === 0 || preselected.includes(li.id)) init[li.id] = startWeight(li)?.toString() ?? ''
    }
    return init
  })
  const [work, setWork] = useState(() =>
    lineItems
      .filter((li) => li.work_needed)
      .map((li) => (lineItems.length > 1 ? `${li.line_index}. ${li.work_needed}` : li.work_needed))
      .join('\n'),
  )
  const [expectedBack, setExpectedBack] = useState('')
  const [declared, setDeclared] = useState('')
  const [quote, setQuote] = useState('')
  const [photos, setPhotos] = useState<StripPhoto[]>([])
  const [error, setError] = useState<string | null>(null)

  const workshop = workshops.find((w) => w.id === vendorId)

  function submit() {
    setError(null)
    const items = Object.entries(picked).map(([id, w]) => ({ lineItemId: id, weightOut: parseGrams(w) }))
    if (!vendorId) return setError(x.errors.repair_sendout_workshop_not_found)
    if (items.length === 0) return setError(x.errors.repair_sendout_items_invalid)
    const bad = items.find((i) => i.weightOut == null)
    if (bad) {
      const li = lineItems.find((l) => l.id === bad.lineItemId)
      return setError(x.errors.repair_sendout_weight_required.replace('{n}', String(li?.line_index ?? '')))
    }
    const dv = parseMoney(declared)
    const q = parseMoney(quote)
    if (dv === undefined || q === undefined) return setError(x.errors.repair_sendout_amount_invalid)
    start(async () => {
      const r = await sendOutAction({
        ticketId,
        vendorId,
        items: items.map((i) => ({ lineItemId: i.lineItemId, weightOut: i.weightOut as number })),
        work,
        expectedBack,
        declaredValue: dv,
        quote: workshop?.isSol ? null : q,
        previousId,
        photos: photos.map((p) => ({ path: p.path })),
      })
      if (!r.ok) return setError(errorText(r))
      router.refresh()
      onSent({ id: r.id as string, number: r.number as string })
    })
  }

  if (workshops.length === 0) {
    return (
      <div className="mt-3 rounded-md border border-border bg-background p-3 text-sm">
        {x.noWorkshops}{' '}
        <Link href="/repair/workshops" className="font-semibold text-blue hover:underline">
          {x.workshopsLink}
        </Link>
        <div className="mt-2">
          <button type="button" onClick={onCancel} className={OUTLINE_BTN}>
            {x.cancel}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="mt-3 space-y-3 rounded-md border border-border bg-background p-3">
      <h3 className="font-semibold text-foreground">{previousId ? x.sendAgainTitle : x.sendTitle}</h3>
      <p className="text-sm text-text-secondary">{x.sendHelp}</p>
      <label className="block max-w-sm">
        <span className={`block ${LABEL}`}>{x.workshop}</span>
        <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className={`${INPUT} mt-1`}>
          <option value="">{x.pickWorkshop}</option>
          {workshops.map((w) => (
            <option key={w.id} value={w.id}>
              {w.isSol ? x.solWorkshopOption.replace('{name}', w.name) : w.name}
            </option>
          ))}
        </select>
      </label>

      <fieldset>
        <legend className={LABEL}>{x.itemsLabel}</legend>
        <div className="mt-1 space-y-2">
          {lineItems.map((li) => {
            const on = li.id in picked
            return (
              <div key={li.id} className="flex flex-wrap items-center gap-3">
                <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(e) =>
                      setPicked((p) => {
                        const next = { ...p }
                        if (e.target.checked) next[li.id] = startWeight(li)?.toString() ?? ''
                        else delete next[li.id]
                        return next
                      })
                    }
                  />
                  <span className="font-mono text-text-secondary">{li.line_index}.</span>
                  <span className="truncate font-semibold text-foreground">{li.title}</span>
                </label>
                {on ? (
                  <label className="flex items-center gap-2 text-sm">
                    <span className={LABEL}>{x.weightOut}</span>
                    <input
                      inputMode="decimal"
                      value={picked[li.id]}
                      onChange={(e) => setPicked((p) => ({ ...p, [li.id]: e.target.value }))}
                      className={`${INPUT} w-28`}
                    />
                    <span className="text-text-secondary">g</span>
                  </label>
                ) : null}
              </div>
            )
          })}
        </div>
      </fieldset>

      <label className="block">
        <span className={`block ${LABEL}`}>{x.workLabel}</span>
        <textarea value={work} maxLength={1000} rows={3} onChange={(e) => setWork(e.target.value)} className={`${INPUT} mt-1 h-auto py-2`} />
      </label>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className={`block ${LABEL}`}>{x.expectedBack}</span>
          <input type="date" value={expectedBack} onChange={(e) => setExpectedBack(e.target.value)} className={`${INPUT} mt-1`} />
          {!expectedBack && workshop?.turnaroundDays ? (
            <span className="mt-1 block text-xs text-text-secondary">{x.expectedBackDefault.replace('{n}', String(workshop.turnaroundDays))}</span>
          ) : null}
        </label>
        <label className="block">
          <span className={`block ${LABEL}`}>{x.declaredValue}</span>
          <input inputMode="decimal" value={declared} onChange={(e) => setDeclared(e.target.value)} className={`${INPUT} mt-1`} />
        </label>
        {workshop?.isSol ? (
          <p className="self-end text-sm text-text-secondary">{x.solQuoteHelp}</p>
        ) : (
          <label className="block">
            <span className={`block ${LABEL}`}>{x.quote}</span>
            <input inputMode="decimal" value={quote} onChange={(e) => setQuote(e.target.value)} className={`${INPUT} mt-1`} />
          </label>
        )}
      </div>

      <PhotoStrip tenantId={tenantId} bucket="repair-photos" photos={photos} onChange={setPhotos} label={x.photosOut} />

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={submit} className={PRIMARY_BTN}>
          {pending ? x.saving : x.sendConfirm}
        </button>
        <button type="button" disabled={pending} onClick={onCancel} className={OUTLINE_BTN}>
          {x.cancel}
        </button>
      </div>
    </div>
  )
}

function StatusTag({ status, due }: { status: SendoutStatus; due: ReturnType<typeof sendoutDue> }) {
  const { t } = useI18n()
  const x = t.sendout
  const tone =
    status === 'out'
      ? due === 'late'
        ? 'bg-danger/10 text-danger'
        : 'bg-info/10 text-info'
      : status === 'returned'
        ? 'bg-success/10 text-success'
        : status === 'cancelled'
          ? 'bg-background text-text-secondary'
          : 'bg-warning/10 text-warning'
  return (
    <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${tone}`}>
      {status === 'out' && due === 'late' ? x.late : x.statuses[status]}
    </span>
  )
}

export function SendoutRow({
  sendout: s,
  ticketId,
  tenantId,
  today,
  canManage,
  canSendAgain,
  onSendAgain,
}: {
  sendout: SendoutView
  ticketId: string
  tenantId: string
  today: string
  canManage: boolean
  canSendAgain: boolean
  onSendAgain: () => void
}) {
  const { t } = useI18n()
  const x = t.sendout
  const [mode, setMode] = useState<'none' | 'receive' | 'edit' | 'close'>('none')
  const due = sendoutDue(s.expectedBack, today, s.status)
  const out = s.status === 'out'

  return (
    <div className="rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono font-bold text-foreground">{s.number}</span>
        <StatusTag status={s.status} due={due} />
        <span className="font-semibold text-foreground">{s.vendor}</span>
        {s.vendorPhone ? <span className="text-sm text-text-secondary">{s.vendorPhone}</span> : null}
        <span className="text-sm text-text-secondary">{x.sentOn.replace('{d}', s.sentAt.slice(0, 10))}</span>
        {out && s.expectedBack ? (
          <span className={`text-sm ${due === 'late' ? 'font-semibold text-danger' : 'text-text-secondary'}`}>
            {x.dueBack.replace('{d}', s.expectedBack)}
          </span>
        ) : null}
        <a href={`/api/print/repair-sendout/${s.id}`} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-blue hover:underline">
          <Printer size={14} />
          {x.printSlip}
        </a>
      </div>
      <ul className="mt-2 space-y-0.5 text-sm">
        {s.items.map((i) => {
          const d = gramsChange(i.weightOut, i.weightBack)
          return (
            <li key={i.lineItemId}>
              <span className="font-mono text-text-secondary">{i.lineIndex}.</span> {i.title} ·{' '}
              <span className="font-mono">{x.gramsOut.replace('{g}', i.weightOut.toFixed(2))}</span>
              {i.weightBack != null ? (
                <>
                  {' '}
                  · <span className="font-mono">{x.gramsBack.replace('{g}', i.weightBack.toFixed(2))}</span>
                  {d != null ? <span className="ml-1 font-semibold text-warning">({fmtGramsChange(d)})</span> : null}
                </>
              ) : null}
            </li>
          )
        })}
      </ul>
      {s.workRequested ? <p className="mt-1 whitespace-pre-line text-sm text-text-secondary">{s.workRequested}</p> : null}
      <div className="mt-1 flex flex-wrap gap-x-4 text-sm text-text-secondary">
        {s.declaredValue != null ? <span>{x.declaredShort.replace('{v}', formatMoney(s.declaredValue))}</span> : null}
        {s.quote != null ? <span>{x.quoteShort.replace('{v}', formatMoney(s.quote))}</span> : null}
        {s.finalCost != null ? <span>{x.finalShort.replace('{v}', formatMoney(s.finalCost))}</span> : null}
        {s.billId ? (
          <Link href={`/inventory/receiving/${s.billId}`} className="font-semibold text-blue hover:underline">
            {x.billLink.replace('{n}', s.billNumber ?? '')}
          </Link>
        ) : null}
      </div>
      {s.endNote ? <p className="mt-1 text-sm text-foreground">{s.endNote}</p> : null}
      {s.partner && out ? <PartnerLine sendout={s} ticketId={ticketId} /> : null}
      {s.photos.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {s.photos.map((p) =>
            p.url ? (
              <a key={p.id} href={p.url} target="_blank" rel="noreferrer" title={p.kind === 'sendout_out' ? t.repair.detail.photoTabSendoutOut : t.repair.detail.photoTabSendoutBack}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a signed storage URL, sized by CSS */}
                <img src={p.url} alt="" className="h-16 w-16 rounded-md border border-border object-cover" />
              </a>
            ) : null,
          )}
        </div>
      ) : null}

      {out && mode === 'none' ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!partnerCanReceive(s.partner?.status ?? null)}
            title={partnerCanReceive(s.partner?.status ?? null) ? undefined : x.partnerNotShipped}
            onClick={() => setMode('receive')}
            className={`${PRIMARY_BTN} h-9 px-3`}
          >
            {x.receiveBtn}
          </button>
          <button type="button" onClick={() => setMode('edit')} className={`${OUTLINE_BTN} h-9 px-3`}>
            {x.editBtn}
          </button>
          <button type="button" onClick={() => setMode('close')} className={`${OUTLINE_BTN} h-9 px-3`}>
            {x.closeBtn}
          </button>
        </div>
      ) : null}
      {!out && canSendAgain && (s.status === 'rejected' || s.status === 'damaged') ? (
        <button type="button" onClick={onSendAgain} className={`${OUTLINE_BTN} mt-2 h-9 px-3`}>
          {x.sendAgainBtn}
        </button>
      ) : null}

      {mode === 'receive' ? <ReceiveForm sendout={s} ticketId={ticketId} tenantId={tenantId} onDone={() => setMode('none')} /> : null}
      {mode === 'edit' ? <EditForm sendout={s} ticketId={ticketId} onDone={() => setMode('none')} /> : null}
      {mode === 'close' ? <CloseForm sendout={s} ticketId={ticketId} canManage={canManage} onDone={() => setMode('none')} /> : null}
    </div>
  )
}

function ReceiveForm({ sendout: s, ticketId, tenantId, onDone }: { sendout: SendoutView; ticketId: string; tenantId: string; onDone: () => void }) {
  const { t } = useI18n()
  const x = t.sendout
  const router = useRouter()
  const errorText = useSendoutError()
  const [pending, start] = useTransition()
  const [outcome, setOutcome] = useState<SendoutBackOutcome>('returned')
  const [weights, setWeights] = useState<Record<string, string>>({})
  const partnerPrice = s.partner ? (s.partner.status === 'shipped_back' ? (s.partner.price ?? 0) : 0) : null
  const [cost, setCost] = useState(partnerPrice != null ? partnerPrice.toFixed(2) : s.quote != null ? s.quote.toFixed(2) : '')
  const [note, setNote] = useState('')
  const [photos, setPhotos] = useState<StripPhoto[]>([])
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  function submit() {
    setError(null)
    const items = s.items.map((i) => ({ lineItemId: i.lineItemId, weightBack: parseGrams(weights[i.lineItemId]) }))
    if (items.some((i) => i.weightBack == null)) return setError(x.errors.repair_sendout_weight_back_required)
    const c = partnerPrice != null ? null : outcome === 'returned' ? parseMoney(cost) : null
    if (c === undefined) return setError(x.errors.repair_sendout_amount_invalid)
    if (outcome === 'damaged' && note.trim().length < 3) return setError(x.errors.repair_sendout_note_required)
    start(async () => {
      const r = await receiveSendoutAction({
        sendoutId: s.id,
        ticketId,
        outcome,
        items: items.map((i) => ({ lineItemId: i.lineItemId, weightBack: i.weightBack as number })),
        finalCost: c,
        note,
        photos: photos.map((p) => ({ path: p.path })),
      })
      if (!r.ok) return setError(errorText(r))
      setDone(r.billNumber ? x.receivedBill.replace('{n}', r.billNumber) : x.receivedOk)
      router.refresh()
    })
  }

  if (done) {
    return (
      <p role="status" className="mt-2 text-sm font-semibold text-success">
        {done}
      </p>
    )
  }

  return (
    <div className="mt-3 space-y-3 rounded-md border border-border bg-background p-3">
      <h3 className="font-semibold text-foreground">{x.receiveTitle}</h3>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className={`mb-1 ${LABEL}`}>{x.outcomeLabel}</legend>
        {(['returned', 'rejected', 'damaged'] as const).map((o) => (
          <label key={o} className="flex items-center gap-2">
            <input type="radio" name={`outcome-${s.id}`} checked={outcome === o} onChange={() => setOutcome(o)} />
            {x.outcomes[o]}
          </label>
        ))}
      </fieldset>
      <p className="text-sm text-text-secondary">{x.outcomeHelp[outcome]}</p>
      <div className="space-y-2">
        {s.items.map((i) => {
          const d = gramsChange(i.weightOut, parseGrams(weights[i.lineItemId]))
          return (
            <label key={i.lineItemId} className="flex flex-wrap items-center gap-3 text-sm">
              <span className="min-w-0 flex-1 truncate">
                <span className="font-mono text-text-secondary">{i.lineIndex}.</span> {i.title} ·{' '}
                <span className="font-mono">{x.gramsOut.replace('{g}', i.weightOut.toFixed(2))}</span>
              </span>
              <span className={LABEL}>{x.weightBack}</span>
              <input
                inputMode="decimal"
                value={weights[i.lineItemId] ?? ''}
                onChange={(e) => setWeights((w) => ({ ...w, [i.lineItemId]: e.target.value }))}
                className={`${INPUT} w-28`}
              />
              <span className="text-text-secondary">g</span>
              {d != null ? <span className="font-semibold text-warning">{fmtGramsChange(d)}</span> : null}
            </label>
          )
        })}
      </div>
      {outcome === 'returned' && partnerPrice != null ? (
        <p className="text-sm text-foreground">{x.partnerPriceFixed.replace('{v}', formatMoney(partnerPrice))}</p>
      ) : null}
      {outcome === 'returned' && partnerPrice == null ? (
        <label className="block max-w-xs">
          <span className={`block ${LABEL}`}>{x.finalCost}</span>
          <input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} className={`${INPUT} mt-1`} />
          <span className="mt-1 block text-xs text-text-secondary">{x.finalCostHelp}</span>
        </label>
      ) : null}
      <label className="block">
        <span className={`block ${LABEL}`}>{outcome === 'damaged' ? x.noteRequired : x.note}</span>
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={`${INPUT} mt-1`} />
      </label>
      <PhotoStrip tenantId={tenantId} bucket="repair-photos" photos={photos} onChange={setPhotos} label={x.photosBack} />
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={submit} className={PRIMARY_BTN}>
          {pending ? x.saving : x.receiveConfirm}
        </button>
        <button type="button" disabled={pending} onClick={onDone} className={OUTLINE_BTN}>
          {x.cancel}
        </button>
      </div>
    </div>
  )
}

function EditForm({ sendout: s, ticketId, onDone }: { sendout: SendoutView; ticketId: string; onDone: () => void }) {
  const { t } = useI18n()
  const x = t.sendout
  const router = useRouter()
  const errorText = useSendoutError()
  const [pending, start] = useTransition()
  const [quote, setQuote] = useState(s.quote != null ? s.quote.toFixed(2) : '')
  const [back, setBack] = useState(s.expectedBack ?? '')
  const isSol = s.partner != null
  const [error, setError] = useState<string | null>(null)

  function submit() {
    setError(null)
    const q = isSol ? s.quote : parseMoney(quote)
    if (q === undefined) return setError(x.errors.repair_sendout_amount_invalid)
    start(async () => {
      const r = await updateSendoutAction({ sendoutId: s.id, ticketId, quote: q, expectedBack: back })
      if (!r.ok) return setError(errorText(r))
      router.refresh()
      onDone()
    })
  }

  return (
    <div className="mt-3 flex flex-wrap items-end gap-3 rounded-md border border-border bg-background p-3">
      {isSol ? null : (
        <label className="block w-40">
          <span className={`block ${LABEL}`}>{x.quote}</span>
          <input inputMode="decimal" value={quote} onChange={(e) => setQuote(e.target.value)} className={`${INPUT} mt-1`} />
        </label>
      )}
      <label className="block w-44">
        <span className={`block ${LABEL}`}>{x.expectedBack}</span>
        <input type="date" value={back} onChange={(e) => setBack(e.target.value)} className={`${INPUT} mt-1`} />
      </label>
      <button type="button" disabled={pending} onClick={submit} className={`${PRIMARY_BTN} ${FOCUS}`}>
        {pending ? x.saving : x.save}
      </button>
      <button type="button" disabled={pending} onClick={onDone} className={OUTLINE_BTN}>
        {x.cancel}
      </button>
      {error ? (
        <p role="alert" className="w-full text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function CloseForm({ sendout: s, ticketId, canManage, onDone }: { sendout: SendoutView; ticketId: string; canManage: boolean; onDone: () => void }) {
  const { t } = useI18n()
  const x = t.sendout
  const router = useRouter()
  const errorText = useSendoutError()
  const [pending, start] = useTransition()
  const [kind, setKind] = useState<SendoutCloseKind>('cancelled')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  function submit() {
    setError(null)
    if (note.trim().length < 3) return setError(x.errors.repair_sendout_note_required)
    start(async () => {
      const r = await closeSendoutAction({ sendoutId: s.id, ticketId, kind, note })
      if (!r.ok) return setError(errorText(r))
      router.refresh()
      onDone()
    })
  }

  return (
    <div className="mt-3 space-y-3 rounded-md border border-border bg-background p-3">
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className={`mb-1 ${LABEL}`}>{x.closeLabel}</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name={`close-${s.id}`} checked={kind === 'cancelled'} onChange={() => setKind('cancelled')} />
          {x.statuses.cancelled}
        </label>
        <label className={`flex items-center gap-2 ${canManage ? '' : 'opacity-50'}`}>
          <input type="radio" name={`close-${s.id}`} disabled={!canManage} checked={kind === 'lost'} onChange={() => setKind('lost')} />
          {x.statuses.lost}
        </label>
      </fieldset>
      <p className="text-sm text-text-secondary">{kind === 'lost' ? x.closeLostHelp : x.closeCancelHelp}</p>
      <label className="block">
        <span className={`block ${LABEL}`}>{x.noteRequired}</span>
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={`${INPUT} mt-1`} />
      </label>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={submit} className={PRIMARY_BTN}>
          {pending ? x.saving : x.closeConfirm}
        </button>
        <button type="button" disabled={pending} onClick={onDone} className={OUTLINE_BTN}>
          {x.cancel}
        </button>
      </div>
    </div>
  )
}

/** A Sol workshop's progress on its own ticket, and the store's approval of
 *  its quote (patches/0334, D5) — the one thing the store does on it. */
function PartnerLine({ sendout: s, ticketId }: { sendout: SendoutView; ticketId: string }) {
  const { t } = useI18n()
  const x = t.sendout
  const router = useRouter()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const partnerError = usePartnerError()
  const p = s.partner
  if (!p) return null
  const waiting = p.status === 'awaiting_approval'

  function approve() {
    setError(null)
    start(async () => {
      const r = await approvePartnerQuoteAction(s.id, ticketId)
      if (!r.ok) return setError(partnerError(r.error))
      router.refresh()
    })
  }

  return (
    <div className={`mt-2 rounded-md border px-3 py-2 text-sm ${waiting ? 'border-warning/40 bg-warning/5' : 'border-border bg-background'}`}>
      <span className="font-semibold text-foreground">{x.partnerStatusLabel}</span>{' '}
      {p.status ? t.repairPartners.statuses[p.status] : '—'}
      {p.quote != null ? <span className="ml-2 text-text-secondary">{x.quoteShort.replace('{v}', formatMoney(p.quote))}</span> : null}
      {p.status === 'shipped_back' && p.price != null ? (
        <span className="ml-2 text-text-secondary">{x.partnerPrice.replace('{v}', formatMoney(p.price))}</span>
      ) : null}
      {waiting ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-text-secondary">{x.partnerApproveHelp}</span>
          <button type="button" disabled={pending} onClick={approve} className={`${PRIMARY_BTN} h-9 px-3`}>
            {pending ? x.saving : x.partnerApproveBtn}
          </button>
        </div>
      ) : null}
      {!partnerCanReceive(p.status) ? <p className="mt-1 text-xs text-text-secondary">{x.partnerNotShipped}</p> : null}
      {error ? (
        <p role="alert" className="mt-1 text-danger">
          {error}
        </p>
      ) : null}
    </div>
  )
}
