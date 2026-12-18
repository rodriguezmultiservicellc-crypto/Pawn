'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, MagnifyingGlass, Plus, Trash } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { FOCUS, INPUT, LABEL, OUTLINE_BTN, PRIMARY_BTN } from '@/lib/ui/ledger'
import { formatMoney } from '@/lib/format/money'
import { PurityField } from '@/components/pawn/PurityField'
import { VendorDialog } from '@/components/inventory/VendorDialog'
import { inventoryCategoryOptions, inventoryMetalOptions } from '@/components/inventory/options'
import { purityAfterMetalChange, purityText } from '@/lib/spot-prices/purity'
import {
  costGroup,
  isBlankGroup,
  isBlankPiece,
  toScaled,
  type CostedGroup,
  type ReceiptGroupInput,
  type ReceiptPieceInput,
  type ReceiptPricing,
  type Vendor,
} from '@/lib/inventory/receiving'
import { receiveInventoryAction, receivingItemByNumberAction, type ReceiveError, type ReceiveInput } from '../actions'
import type { ReceivingDraft } from '@/lib/supplier-catalog/to-inventory'
import { DrawerCheckbox, TermsPicker, termsOf, useTermsText, type TermsValue } from '@/components/inventory/Payables'
import { PAYMENT_METHODS, dueDateFor, type VendorPaymentMethod } from '@/lib/inventory/payables'

type Piece = ReceiptPieceInput & { key: number }
type Group = Omit<ReceiptGroupInput, 'pieces'> & {
  key: number
  label: string
  pieces: Piece[]
  /** A supplier item's pictures (Add by item number): copied onto the pieces. */
  imageUrls?: string[]
}

let nextKey = 1
const newPiece = (category = 'other'): Piece => ({
  key: nextKey++,
  description: '',
  category,
  weight: '',
  qty: '',
  listPrice: '',
})

/** Grams of every piece of a group (weight x qty), or null when one is not
 *  weighed. Blank rows are left out, as costGroup does. */
function weighedGrams(g: Group): number | null {
  let sum = 0
  let any = false
  for (const p of g.pieces) {
    if (isBlankPiece(p)) continue
    const w = toScaled(p.weight)
    if (w == null) return null
    const q = p.qty.trim() === '' ? 1 : Number(p.qty)
    if (!Number.isInteger(q) || q < 1) return null
    sum += (Number(w) / 10_000) * q
    any = true
  }
  return any ? Math.round(sum * 10_000) / 10_000 : null
}

/** Each piece row's cost: the sum of the items (its copies) that came
 *  from it; null for a blank row or while the group cannot be priced. */
function rowCosts(g: Group, c: CostedGroup): Array<number | null> {
  return g.pieces.map((_, p) => {
    if (!c.ok) return null
    const mine = c.items.filter((i) => i.piece === p)
    return mine.length ? Math.round(mine.reduce((s, i) => s + i.cost, 0) * 100) / 100 : null
  })
}

/** The piece field a costGroup error points at (to outline it in red). */
const ERROR_FIELD: Partial<Record<string, keyof ReceiptPieceInput>> = {
  description: 'description',
  weight: 'weight',
  weightRequired: 'weight',
  qty: 'qty',
  listPrice: 'listPrice',
}

/** Field labels: block, so every box in a row starts at the same height. */
const LBL = `block ${LABEL}`

/**
 * Receive inventory: 1 Vendor (invoice, date) · 2 Items in cost groups
 * (per piece / per gram / group by gram) · 3 Review → one receipt, every
 * piece its own inventory item (patches/0140). Costs are figured here for
 * the screen with costGroup(); the server figures them again.
 */
export default function ReceiveWizard({
  vendors: initialVendors,
  today,
  canMemo = false,
}: {
  vendors: Vendor[]
  today: string
  /** 'inventory.memo': "Received on memo" is offered (patches/0328). */
  canMemo?: boolean
}) {
  const { t } = useI18n()
  const tr = t.inventory.receiving
  const router = useRouter()
  const [step, setStep] = useState<0 | 1 | 2>(0)
  const [vendors, setVendors] = useState(initialVendors)
  const [vendorId, setVendorId] = useState('')
  const [invoice, setInvoice] = useState('')
  const [receivedOn, setReceivedOn] = useState(today)
  const [notes, setNotes] = useState('')
  // Terms (patches/0141): owed by a due date, or paid at the counter.
  const [termsValue, setTermsValue] = useState<TermsValue>({ choice: 'due', otherDays: '' })
  const [payMethod, setPayMethod] = useState<VendorPaymentMethod>('check')
  const [payReference, setPayReference] = useState('')
  const [payFromDrawer, setPayFromDrawer] = useState(false)
  const [groups, setGroups] = useState<Group[]>([])
  // Received on memo (patches/0328): owes nothing now, every piece goes on memo.
  const [onMemo, setOnMemo] = useState(false)
  const [memoReturnBy, setMemoReturnBy] = useState('')
  const [vendorDialog, setVendorDialog] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const activeVendors = vendors.filter((v) => v.is_active)
  const vendor = vendors.find((v) => v.id === vendorId) ?? null
  const costed = useMemo(() => groups.map((g) => costGroup(g)), [groups])
  const itemsOk = groups.length > 0 && costed.every((c) => c.ok)
  const totalItems = costed.reduce((s, c) => s + (c.ok ? c.items.length : 0), 0)
  const totalCost = Math.round(costed.reduce((s, c) => s + (c.ok ? c.cost : 0), 0) * 100) / 100
  const categories = inventoryCategoryOptions(t.inventory)
  const categoryLabel = (v: string) => categories.find((c) => c.value === v)?.label ?? v
  const metals = inventoryMetalOptions(t.inventory)
  const tp = tr.pay
  const terms = termsOf(termsValue)
  const paidNow = !onMemo && termsValue.choice === 'paid'
  const termsText = useTermsText()

  function addGroup(pricing: ReceiptPricing) {
    const last = groups[groups.length - 1]
    setGroups((gs) => [
      ...gs,
      {
        key: nextKey++,
        pricing,
        rate: '',
        groupGrams: '',
        metal: last?.metal ?? 'gold',
        karat: last?.karat ?? '',
        label: '',
        pieces: [newPiece(last?.pieces[last.pieces.length - 1]?.category ?? 'other')],
      },
    ])
  }
  /** A supplier item by its number → its own per-piece group (Eddy,
   *  2026-12-09). An untouched blank group is replaced, not kept. */
  function addFromCatalog(d: ReceivingDraft) {
    const group: Group = {
      key: nextKey++,
      pricing: 'piece',
      rate: d.rate,
      groupGrams: '',
      metal: d.metal,
      karat: d.karat,
      label: d.label,
      pieces: [{ ...newPiece(d.category), description: d.description, weight: d.weight, qty: '1', listPrice: d.listPrice }],
      imageUrls: d.imageUrls,
    }
    setGroups((gs) => [...gs.filter((g) => !isBlankGroup(g)), group])
  }
  const patchGroup = (key: number, patch: Partial<Group>) =>
    setGroups((gs) => gs.map((g) => (g.key === key ? { ...g, ...patch } : g)))
  const patchPiece = (gkey: number, pkey: number, patch: Partial<Piece>) =>
    setGroups((gs) =>
      gs.map((g) =>
        g.key === gkey ? { ...g, pieces: g.pieces.map((p) => (p.key === pkey ? { ...p, ...patch } : p)) } : g,
      ),
    )

  function groupErrorText(c: CostedGroup): string | null {
    if (c.ok) return null
    const msg = tr.errors[c.error]
    return c.piece == null ? msg : tr.pieceError.replace('{n}', String(c.piece + 1)).replace('{error}', msg)
  }

  function actionErrorText(e: ReceiveError): string {
    if (e.startsWith('group:')) {
      const [, n, code] = e.split(':')
      return `${tr.groupNumber.replace('{n}', String(Number(n) + 1))}: ${tr.errors[code as keyof typeof tr.errors] ?? tr.actionErrors.invalid}`
    }
    return tr.actionErrors[e as keyof typeof tr.actionErrors] ?? tr.actionErrors.failed
  }

  function receive() {
    setError(null)
    if (!terms) return
    start(async () => {
      const r = await receiveInventoryAction({
        vendorId,
        invoiceNumber: invoice,
        receivedOn,
        notes,
        terms: terms.terms,
        netDays: terms.netDays,
        payNow: paidNow
          ? { method: payMethod, reference: payReference, fromDrawer: payMethod === 'cash' && payFromDrawer }
          : null,
        onMemo,
        memoReturnBy: onMemo ? memoReturnBy : '',
        groups: groups.map((g) => ({
          pricing: g.pricing,
          rate: g.rate,
          groupGrams: g.groupGrams,
          metal: g.metal as ReceiveInput['groups'][number]['metal'],
          karat: g.karat,
          label: g.label,
          imageUrls: g.imageUrls,
          pieces: g.pieces.map((p) => ({
            description: p.description,
            category: p.category as ReceiveInput['groups'][number]['pieces'][number]['category'],
            weight: p.weight,
            qty: p.qty,
            listPrice: p.listPrice,
          })),
        })),
      })
      if (r.ok) router.push(`/inventory/receiving/${r.receiptId}?new=1`)
      else setError(actionErrorText(r.error))
    })
  }

  const itemsText = (n: number, cost: number) =>
    (n === 1 ? tr.groupTotalOne : tr.groupTotal.replace('{n}', String(n))).replace('{cost}', formatMoney(cost))

  const steps = [tr.steps.vendor, tr.steps.items, tr.steps.review]

  return (
    <div className="space-y-5">
      <Link href="/inventory/receiving" className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowLeft size={14} weight="bold" />
        {tr.backToList}
      </Link>
      <header>
        <h1 className="font-display text-2xl font-bold text-foreground">{tr.receive}</h1>
        <ol className="mt-3 flex flex-wrap gap-2">
          {steps.map((s, i) => (
            <li
              key={s}
              aria-current={step === i ? 'step' : undefined}
              className={`rounded-full px-3 py-1 text-sm font-semibold ${
                step === i ? 'bg-navy text-white' : i < step ? 'bg-success/15 text-foreground' : 'bg-background text-muted'
              }`}
            >
              {i + 1}. {s}
            </li>
          ))}
        </ol>
      </header>

      {/* ── 1. Vendor ─────────────────────────────────────────────────────── */}
      {step === 0 ? (
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-end gap-3">
            <label className="block min-w-64 flex-1">
              <span className={LABEL}>{tr.vendor}</span>
              <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className={`${INPUT} mt-1`}>
                <option value="">{activeVendors.length ? tr.pickVendor : tr.noVendors}</option>
                {activeVendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={() => setVendorDialog(true)} className={OUTLINE_BTN}>
              <Plus size={16} weight="bold" />
              {tr.newVendor}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={LABEL}>{tr.invoice}</span>
              <input value={invoice} maxLength={80} onChange={(e) => setInvoice(e.target.value)} className={`${INPUT} mt-1`} />
            </label>
            <label className="block">
              <span className={LABEL}>{tr.receivedOn}</span>
              <input
                type="date"
                required
                max={today}
                value={receivedOn}
                onChange={(e) => setReceivedOn(e.target.value)}
                className={`${INPUT} mt-1`}
              />
            </label>
          </div>
          <label className="block">
            <span className={LABEL}>{tr.notes}</span>
            <textarea
              rows={2}
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-blue"
            />
          </label>

          {canMemo ? (
            <div className="space-y-2 border-t border-border pt-4">
              <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <input type="checkbox" checked={onMemo} onChange={(e) => setOnMemo(e.target.checked)} className="h-4 w-4" />
                {t.memo.receiveOnMemo}
              </label>
              {onMemo ? (
                <>
                  <p className="text-sm text-text-secondary">{t.memo.receiveOnMemoHelp}</p>
                  <label className="block max-w-xs">
                    <span className={LABEL}>{t.memo.returnByLabel}</span>
                    <input type="date" value={memoReturnBy} onChange={(e) => setMemoReturnBy(e.target.value)} className={`${INPUT} mt-1`} />
                  </label>
                </>
              ) : null}
            </div>
          ) : null}

          <div className={`space-y-3 border-t border-border pt-4 ${onMemo ? 'hidden' : ''}`}>
            <TermsPicker value={termsValue} onChange={setTermsValue} allowPaidNow />
            {paidNow ? (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className={LBL}>{tp.method}</span>
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value as VendorPaymentMethod)}
                      className={`${INPUT} mt-1`}
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {tp.methods[m]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className={LBL}>{tp.reference}</span>
                    <input
                      value={payReference}
                      maxLength={80}
                      onChange={(e) => setPayReference(e.target.value)}
                      className={`${INPUT} mt-1`}
                    />
                  </label>
                </div>
                {payMethod === 'cash' ? <DrawerCheckbox checked={payFromDrawer} onChange={setPayFromDrawer} /> : null}
              </>
            ) : terms ? (
              <p className="text-sm text-text-secondary">
                {tp.dueOn.replace('{date}', dueDateFor(receivedOn || today, terms.terms, terms.netDays))}
              </p>
            ) : null}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!vendorId || !receivedOn || !terms}
              onClick={() => {
                if (groups.length === 0) addGroup('piece')
                setStep(1)
              }}
              className={`${PRIMARY_BTN} h-11`}
            >
              {tr.next}
              <ArrowRight size={16} weight="bold" />
            </button>
          </div>
        </section>
      ) : null}

      {/* ── 2. Items, in cost groups ─────────────────────────────────────── */}
      {step === 1 ? (
        <div className="space-y-4">
          <ItemNumberBar vendorId={vendorId || null} onFound={addFromCatalog} />
          {groups.map((g, gi) => {
            const c = costed[gi]
            const costs = rowCosts(g, c)
            const weighed = weighedGrams(g)
            const groupG = toScaled(g.groupGrams)
            // Errors show as soon as the group has anything typed in it.
            const live = showErrors || !isBlankGroup(g)
            const err = live ? groupErrorText(c) : null
            const bad = live && !c.ok && c.piece != null ? { piece: c.piece, field: ERROR_FIELD[c.error] } : null
            const cell = (pi: number, field: keyof ReceiptPieceInput, extra = '') =>
              `${INPUT} ${extra} ${bad?.piece === pi && bad.field === field ? 'border-danger' : ''}`
            return (
              <section key={g.key} className="rounded-xl border border-border bg-card">
                <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-foreground">{tr.groupNumber.replace('{n}', String(gi + 1))}</h2>
                    <div role="radiogroup" className="flex flex-wrap gap-1">
                      {(['piece', 'gram', 'group_gram'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          role="radio"
                          aria-checked={g.pricing === p}
                          onClick={() => patchGroup(g.key, { pricing: p })}
                          className={`h-9 rounded-md border px-3 text-sm font-semibold ${FOCUS} ${
                            g.pricing === p ? 'border-navy bg-navy text-white' : 'border-border bg-card text-foreground hover:bg-background'
                          }`}
                        >
                          {tr.pricing[p]}
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setGroups((gs) => gs.filter((x) => x.key !== g.key))}
                    className={`${OUTLINE_BTN} h-9 px-3 text-danger`}
                  >
                    <Trash size={14} weight="bold" />
                    {tr.removeGroup}
                  </button>
                </header>

                <div className="space-y-3 px-4 py-3">
                  <p className="text-sm text-text-secondary">{tr.pricingHelp[g.pricing]}</p>
                  {g.imageUrls && g.imageUrls.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {g.imageUrls.slice(0, 6).map((u) => (
                        // The supplier's picture, shown small; copied onto the pieces when received.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img key={u} src={u.startsWith('https://images.jewelers.services/') && !u.includes('?') ? `${u}?w=120&h=120` : u} alt="" className="h-12 w-12 rounded-md border border-border bg-background object-contain" />
                      ))}
                      <span className="text-sm text-text-secondary">{tr.byNumber.pictures.replace('{n}', String(Math.min(g.imageUrls.length, 6)))}</span>
                    </div>
                  ) : null}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <label className="block">
                      <span className={LBL}>{g.pricing === 'piece' ? tr.ratePiece : tr.rateGram}</span>
                      <input
                        inputMode="decimal"
                        value={g.rate}
                        onChange={(e) => patchGroup(g.key, { rate: e.target.value })}
                        className={`${INPUT} mt-1 text-right font-mono`}
                        placeholder="0.00"
                      />
                    </label>
                    {g.pricing === 'group_gram' ? (
                      <label className="block">
                        <span className={LBL}>{tr.groupGrams}</span>
                        <input
                          inputMode="decimal"
                          value={g.groupGrams}
                          onChange={(e) => patchGroup(g.key, { groupGrams: e.target.value })}
                          className={`${INPUT} mt-1 text-right font-mono`}
                          placeholder="0.0"
                        />
                      </label>
                    ) : null}
                    <label className="block">
                      <span className={LBL}>{tr.metal}</span>
                      <select
                        value={g.metal}
                        onChange={(e) =>
                          patchGroup(g.key, {
                            metal: e.target.value,
                            karat: purityAfterMetalChange(g.metal, e.target.value, g.karat),
                          })
                        }
                        className={`${INPUT} mt-1`}
                      >
                        {metals.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div>
                      <PurityField
                        metal={g.metal}
                        value={g.karat}
                        onChange={(k) => patchGroup(g.key, { karat: k })}
                        labelClassName={LBL}
                      />
                    </div>
                    <label className="block">
                      <span className={LBL}>{tr.groupLabel}</span>
                      <input
                        value={g.label}
                        maxLength={200}
                        onChange={(e) => patchGroup(g.key, { label: e.target.value })}
                        className={`${INPUT} mt-1`}
                      />
                    </label>
                  </div>

                  {g.pricing === 'group_gram' ? (
                    <div className="flex flex-wrap items-center gap-3 text-sm">
                      {weighed != null && (groupG == null || Number(groupG) / 10_000 !== weighed) ? (
                        <button
                          type="button"
                          onClick={() => patchGroup(g.key, { groupGrams: String(weighed) })}
                          className="font-semibold text-blue hover:underline"
                        >
                          {tr.useWeighed.replace('{grams}', String(weighed))}
                        </button>
                      ) : null}
                      {weighed != null && groupG != null && Number(groupG) / 10_000 !== weighed ? (
                        <span className="text-warning">
                          {tr.weighedDiffers.replace('{grams}', String(weighed)).replace('{group}', g.groupGrams.trim())}
                        </span>
                      ) : null}
                      {weighed == null ? <span className="text-text-secondary">{tr.equalShares}</span> : null}
                    </div>
                  ) : null}

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] table-fixed text-sm">
                      <colgroup>
                        <col />
                        <col className="w-44" />
                        <col className="w-28" />
                        <col className="w-20" />
                        <col className="w-32" />
                        <col className="w-32" />
                        <col className="w-14" />
                      </colgroup>
                      <thead>
                        <tr className="text-left">
                          <th className={`${LABEL} pb-1 pr-2`}>{tr.description}</th>
                          <th className={`${LABEL} pb-1 pr-2`}>{tr.category}</th>
                          <th className={`${LABEL} pb-1 pr-2 text-right`}>{tr.weight}</th>
                          <th className={`${LABEL} pb-1 pr-2 text-right`}>{tr.qty}</th>
                          <th className={`${LABEL} pb-1 pr-2 text-right`}>{tr.listPrice}</th>
                          <th className={`${LABEL} pb-1 pr-2 text-right`}>{tr.cost}</th>
                          <th className="pb-1" />
                        </tr>
                      </thead>
                      <tbody>
                        {g.pieces.map((p, pi) => (
                          <tr key={p.key} className="border-t border-border">
                            <td className="py-1.5 pr-2">
                              <input
                                value={p.description}
                                maxLength={500}
                                aria-label={tr.description}
                                onChange={(e) => patchPiece(g.key, p.key, { description: e.target.value })}
                                className={cell(pi, 'description')}
                              />
                            </td>
                            <td className="py-1.5 pr-2">
                              <select
                                value={p.category}
                                aria-label={tr.category}
                                onChange={(e) => patchPiece(g.key, p.key, { category: e.target.value })}
                                className={INPUT}
                              >
                                {categories.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-1.5 pr-2">
                              <input
                                inputMode="decimal"
                                value={p.weight}
                                aria-label={tr.weight}
                                onChange={(e) => patchPiece(g.key, p.key, { weight: e.target.value })}
                                placeholder="0.0"
                                className={cell(pi, 'weight', 'text-right font-mono')}
                              />
                            </td>
                            <td className="py-1.5 pr-2">
                              <input
                                inputMode="numeric"
                                value={p.qty}
                                placeholder="1"
                                aria-label={tr.qty}
                                onChange={(e) => patchPiece(g.key, p.key, { qty: e.target.value })}
                                className={cell(pi, 'qty', 'text-right font-mono')}
                              />
                            </td>
                            <td className="py-1.5 pr-2">
                              <input
                                inputMode="decimal"
                                value={p.listPrice}
                                aria-label={tr.listPrice}
                                onChange={(e) => patchPiece(g.key, p.key, { listPrice: e.target.value })}
                                className={cell(pi, 'listPrice', 'text-right font-mono')}
                              />
                            </td>
                            <td className="whitespace-nowrap py-1.5 pr-2 text-right font-mono">
                              {costs[pi] == null ? '—' : formatMoney(costs[pi])}
                            </td>
                            <td className="py-1.5 text-right">
                              <button
                                type="button"
                                aria-label={tr.removePiece}
                                title={tr.removePiece}
                                disabled={g.pieces.length === 1}
                                onClick={() => patchGroup(g.key, { pieces: g.pieces.filter((x) => x.key !== p.key) })}
                                className={`grid h-11 w-11 place-items-center rounded-md text-muted hover:bg-background hover:text-danger disabled:opacity-30 ${FOCUS}`}
                              >
                                <Trash size={16} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        patchGroup(g.key, { pieces: [...g.pieces, newPiece(g.pieces[g.pieces.length - 1]?.category)] })
                      }
                      className={OUTLINE_BTN}
                    >
                      <Plus size={16} weight="bold" />
                      {tr.addPiece}
                    </button>
                    <span className="font-mono text-sm font-bold text-foreground">
                      {c.ok ? itemsText(c.items.length, c.cost) : null}
                    </span>
                  </div>
                  {err ? <p className="text-sm text-danger">{err}</p> : null}
                </div>
              </section>
            )
          })}

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-border px-4 py-3">
            <span className="text-sm font-semibold text-foreground">{tr.addGroup}</span>
            {(['piece', 'gram', 'group_gram'] as const).map((p) => (
              <button key={p} type="button" onClick={() => addGroup(p)} className={`${OUTLINE_BTN} h-9 px-3`}>
                <Plus size={14} weight="bold" />
                {tr.pricing[p]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={() => setStep(0)} className={OUTLINE_BTN}>
              <ArrowLeft size={16} weight="bold" />
              {tr.back}
            </button>
            <div className="flex items-center gap-4">
              <span className="font-mono text-sm text-foreground">
                {itemsText(totalItems, totalCost)}
              </span>
              <button
                type="button"
                disabled={groups.length === 0}
                onClick={() => {
                  setShowErrors(true)
                  if (itemsOk) setStep(2)
                }}
                className={`${PRIMARY_BTN} h-11`}
              >
                {tr.next}
                <ArrowRight size={16} weight="bold" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ── 3. Review ─────────────────────────────────────────────────────── */}
      {step === 2 ? (
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <h2 className="text-base font-bold text-foreground">{tr.reviewTitle}</h2>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
            <div>
              <dt className={LABEL}>{tp.terms}</dt>
              <dd className="text-foreground">
                {onMemo
                  ? t.memo.receiveOnMemo
                  : paidNow
                  ? `${tp.termOptions.paidNow} · ${tp.methods[payMethod]}${payMethod === 'cash' && payFromDrawer ? ` · ${tp.drawerTag}` : ''}`
                  : terms
                    ? `${termsText(terms.terms, terms.netDays)} · ${tp.dueOn.replace('{date}', dueDateFor(receivedOn, terms.terms, terms.netDays))}`
                    : '—'}
              </dd>
            </div>
            <div>
              <dt className={LABEL}>{tr.vendor}</dt>
              <dd className="font-semibold text-foreground">{vendor?.name}</dd>
            </div>
            <div>
              <dt className={LABEL}>{tr.colInvoice}</dt>
              <dd className="text-foreground">{invoice.trim() || '—'}</dd>
            </div>
            <div>
              <dt className={LABEL}>{tr.receivedOn}</dt>
              <dd className="text-foreground">{receivedOn}</dd>
            </div>
            <div>
              <dt className={LABEL}>{tr.totalCost}</dt>
              <dd className="font-mono text-lg font-bold text-foreground">{formatMoney(totalCost)}</dd>
            </div>
          </dl>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left">
                  <th className={`${LABEL} pb-1`}>#</th>
                  <th className={`${LABEL} pb-1`}>{tr.description}</th>
                  <th className={`${LABEL} pb-1`}>{tr.category}</th>
                  <th className={`${LABEL} pb-1`}>{tr.metal}</th>
                  <th className={`${LABEL} pb-1 text-right`}>{tr.weight}</th>
                  <th className={`${LABEL} pb-1 text-right`}>{tr.listPrice}</th>
                  <th className={`${LABEL} pb-1 text-right`}>{tr.cost}</th>
                </tr>
              </thead>
              <tbody>
                {groups.flatMap((g, gi) => {
                  const c = costed[gi]
                  if (!c.ok) return []
                  const metal = [metals.find((m) => m.value === g.metal && m.value !== '')?.label, purityText(g.metal, g.karat)]
                    .filter(Boolean)
                    .join(' ')
                  return c.items.map((it, ii) => (
                    <tr key={`${g.key}:${ii}`} className="border-t border-border">
                      <td className="py-1.5 text-muted">{gi + 1}</td>
                      <td className="py-1.5 text-foreground">{it.description}</td>
                      <td className="py-1.5">{categoryLabel(it.category)}</td>
                      <td className="py-1.5">{metal || '—'}</td>
                      <td className="py-1.5 text-right font-mono">{it.weightGrams ?? '—'}</td>
                      <td className="py-1.5 text-right font-mono">{formatMoney(it.listPrice)}</td>
                      <td className="py-1.5 text-right font-mono font-semibold">{formatMoney(it.cost)}</td>
                    </tr>
                  ))
                })}
              </tbody>
            </table>
          </div>
          {error ? <p className="text-sm text-danger">{error}</p> : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={() => setStep(1)} disabled={pending} className={OUTLINE_BTN}>
              <ArrowLeft size={16} weight="bold" />
              {tr.back}
            </button>
            <button type="button" onClick={receive} disabled={pending || !itemsOk} className={`${PRIMARY_BTN} h-11`}>
              {pending ? tr.receivingNow : (totalItems === 1 ? tr.receiveNowOne : tr.receiveNow.replace('{n}', String(totalItems)))}
            </button>
          </div>
        </section>
      ) : null}

      {vendorDialog ? (
        <VendorDialog
          vendor={null}
          onClose={() => setVendorDialog(false)}
          onSaved={(v) => {
            setVendors((vs) => [...vs, v].sort((a, b) => a.name.localeCompare(b.name)))
            setVendorId(v.id)
            setVendorDialog(false)
          }}
        />
      ) : null}
    </div>
  )
}

/** "Add by item number" (Eddy, 2026-12-09): the supplier's style number →
 *  one per-piece group, from the store's supplier catalog, else ONE item from
 *  Quality Gold's public page (rule 60). The cost is typed when the catalog
 *  has none. */
function ItemNumberBar({ vendorId, onFound }: { vendorId: string | null; onFound: (d: ReceivingDraft) => void }) {
  const { t } = useI18n()
  const tn = t.inventory.receiving.byNumber
  const [style, setStyle] = useState('')
  const [pending, start] = useTransition()
  const [note, setNote] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null)

  const find = () => {
    if (!style.trim()) return
    setNote(null)
    start(async () => {
      const res = await receivingItemByNumberAction(style, vendorId)
      if (!res.ok) {
        setNote({ tone: 'error', text: tn.errors[res.error] })
        return
      }
      onFound(res.draft)
      setStyle('')
      setNote(
        res.hasCost
          ? { tone: 'ok', text: (res.from === 'catalog' ? tn.addedCatalog : tn.addedQgold).replace('{style}', style.trim().toUpperCase()) }
          : { tone: 'warn', text: tn.typeCost.replace('{style}', style.trim().toUpperCase()) },
      )
    })
  }

  return (
    <div className="space-y-2 rounded-xl border border-border bg-card px-4 py-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className={`block ${LABEL}`}>{tn.label}</span>
          <input
            value={style}
            maxLength={80}
            disabled={pending}
            onChange={(e) => setStyle(e.target.value.toUpperCase())}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                find()
              }
            }}
            placeholder="Y4479CAM"
            className={`${INPUT} mt-1 w-56 font-mono uppercase`}
          />
        </label>
        <button type="button" onClick={find} disabled={pending || !style.trim()} className={`${OUTLINE_BTN} h-11`}>
          <MagnifyingGlass size={16} weight="bold" />
          {pending ? tn.finding : tn.add}
        </button>
        <span className="text-sm text-text-secondary">{tn.help}</span>
      </div>
      {note ? (
        <p className={`text-sm ${note.tone === 'error' ? 'text-danger' : note.tone === 'warn' ? 'text-warning' : 'text-success'}`}>{note.text}</p>
      ) : null}
    </div>
  )
}
