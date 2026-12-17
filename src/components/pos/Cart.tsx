'use client'

import { CardIdNotice } from '@/components/pos/CardIdNotice'
import { isCardIdRefusal } from '@/lib/pos/card-id'
import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowCounterClockwise, CreditCard, MagnifyingGlass, Minus, Plus, Trash } from '@phosphor-icons/react'
import { FindReturnSaleDialog } from './FindReturnSaleDialog'
import { useI18n } from '@/lib/i18n/context'
import { computeLineTotal, computeSubtotal, r4 } from '@/lib/pos/cart'
import {
  computeCartTotals,
  taxBreakdown,
  TAX_EXEMPT_CERTIFICATE_MAX,
  TAX_EXEMPT_REASONS,
  isTaxExemptReason,
  type ShopTax,
  type TaxExemption,
  type TaxExemptReason,
} from '@/lib/pos/sales-tax'
import { addQuickSale, matchKey, nextUnit, unitsLeft, unlinkedLine, type QuickSaleButton, type QuickSaleLayout, type QuickUnit } from '@/lib/pos/quick-sale'
import { Footer, Modal } from './Modal'
import { CardChargeDialog, type ReaderApproved } from './CardChargeDialog'
import { SaleChargeDialog } from './SaleChargeDialog'
import type { PaymentType } from '@/lib/pos/payment-types'
import type { StartReaderResult } from '@/app/(staff)/pos/sales/new/reader-actions'
import type { CardSlip } from './CardSlipFields'
import CustomerPicker, { type CustomerPickerHandle } from '@/components/customers/CustomerPicker'
import QuickCustomerModal from '@/components/customers/QuickCustomerModal'
import { CustomerSalesHistory } from '@/components/pos/CustomerSalesHistory'
import {
  AddInventoryItemDialog,
  type InventoryPickRow,
} from './AddInventoryItemDialog'
import { parseScan } from '@/lib/labels/scan'
import { CartLinePhotos } from './CartLinePhotos'
import { CartItemInfoDialog } from './CartItemInfoDialog'
import { chargedPrice, itemDiscountTotal, priceEdit, withQuantity } from '@/lib/pos/price-edit'
import { resolveScanAction } from '@/app/(staff)/scan-actions'
import { saleStoreCreditAction } from '@/app/(staff)/pos/sales/new/history-actions'

export type CartLineState = {
  inventory_item_id: string | null
  description: string
  quantity: string
  unit_price: string
  line_discount: string
  sku: string | null
  /** Set when a quick sale button made the line (UI only, never submitted). */
  quick_sale_id?: string | null
  /**
   * The price the line came with — an inventory piece's list price, a quick
   * sale button's price (UI only; a hand-typed custom line has none). The
   * Unit box edits against it: a lower price typed there is the line's
   * discount (priceEdit, src/lib/pos/price-edit.ts).
   */
  list_price?: string
  /** What is in the Unit box while the clerk types in it (UI only). */
  price_typed?: string
}

type DiscMode = 'amt' | 'pct'

// "Ledger" layout, drawn with the locked design tokens. Every control is at
// least 44px tall and shows a 3px focus outline.
const FOCUS =
  'focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-blue'
const LABEL = 'text-xs font-semibold uppercase tracking-[0.08em] text-muted'
const OUTLINE_BTN = `inline-flex h-11 items-center gap-1.5 rounded-md border border-border bg-card px-4 text-sm font-semibold transition-colors hover:bg-background disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS}`
const SMALL_INPUT = `h-11 rounded-md border border-border bg-card px-2.5 text-right font-mono text-sm text-foreground outline-none focus:border-blue ${FOCUS}`

export function Cart({
  inventory,
  initialCustomerId,
  shopTax,
  onSubmitSale,
  onSaveAsLayaway,
  busy,
  error,
  layawayDisabled,
  quickSales = [],
  quickSaleLayout = 'row',
  canEditQuickSales = false,
  canAddOutOfStock = false,
  reader = null,
  stripeTestMode = false,
  onStartReaderCharge,
  onReaderApproved,
  onOpenSale,
  onReaderNotPaid,
  paymentTypes = [],
}: {
  /** The reader charge did not go through: withdraw the unpaid sale (true = done). */
  onReaderNotPaid?: (saleId: string) => Promise<boolean>
  /** The shop's active payment types (patches/0196), offered in Split. */
  paymentTypes?: PaymentType[]
  inventory: InventoryPickRow[]
  initialCustomerId?: string | null
  /** The shop's sales tax (Settings → Sales tax): total percent + its tax lines. */
  shopTax?: ShopTax
  onSubmitSale: (
    customerId: string | null,
    lines: CartLineState[],
    taxRate: string,
    discount: string,
    notes: string,
    /** Set when the sale is tax exempt (patches/0097); taxRate is then '0'. */
    exempt: TaxExemption | null,
    tender: 'cash' | 'card' | 'split',
    /** Card machine slip — required when tender is 'card' (patches/0085). */
    card?: CardSlip,
    /** Split (patches/0196): the tenders, as tendersJson() writes them. */
    tendersJson?: string,
    /** Store credit to spend first (the Charge popup); 0 / undefined = none. */
    storeCredit?: number,
  ) => void
  onSaveAsLayaway: (
    customerId: string | null,
    lines: CartLineState[],
    taxRate: string,
    discount: string,
    notes: string,
    exempt: TaxExemption | null,
  ) => void
  busy?: boolean
  error?: string | null
  layawayDisabled?: boolean
  quickSales?: QuickSaleButton[]
  /** Settings → Quick sale (0139): a row above the cart, or tiles left of it. */
  quickSaleLayout?: QuickSaleLayout
  canEditQuickSales?: boolean
  /** 'pos.out_of_stock': may add an item with nothing left in stock. */
  canAddOutOfStock?: boolean
  /** The shop's paired Stripe reader (patches/0086), or null. */
  reader?: { label: string | null } | null
  stripeTestMode?: boolean
  onStartReaderCharge?: (
    customerId: string | null,
    lines: CartLineState[],
    taxRate: string,
    discount: string,
    notes: string,
    exempt: TaxExemption | null,
    /** Split: the tenders booked before the reader takes the rest. */
    tendersJson?: string,
    /** Store credit to spend first; 0 / undefined = none. */
    storeCredit?: number,
  ) => Promise<StartReaderResult>
  onReaderApproved?: (r: ReaderApproved) => void
  onOpenSale?: (saleId: string) => void
}) {
  const { t } = useI18n()
  const ts = t.pos.sale
  const tx = t.salesTax.exempt

  const [lines, setLines] = useState<CartLineState[]>([])
  const [customerId, setCustomerId] = useState<string | null>(
    initialCustomerId ?? null,
  )
  // Tax kept as a percentage in the UI; converted to a fraction on submit.
  // Starts at the shop's own rate; the clerk can change it (exempt sale).
  const [taxPercent, setTaxPercent] = useState<string>(shopTax?.percent ?? '0')
  // Tax exempt (patches/0097): no tax is charged and the sale keeps why.
  const [exempt, setExempt] = useState(false)
  const [exemptReason, setExemptReason] = useState<TaxExemptReason>('resale')
  const [exemptCert, setExemptCert] = useState('')
  const [discMode, setDiscMode] = useState<DiscMode>('amt')
  const [discInput, setDiscInput] = useState<string>('0')
  // "+" beside the customer search: add a walk-in without leaving the sale.
  const customerPickerRef = useRef<CustomerPickerHandle>(null)
  const [showCustomerModal, setShowCustomerModal] = useState(false)
  // Return → find the original sale (Eddy, 2026-12-09).
  const [showReturnFind, setShowReturnFind] = useState(false)
  const [notes, setNotes] = useState<string>('')
  const [showNote, setShowNote] = useState(false)
  // Charge → the payment popup (Eddy, 2026-12-08: like the layaway's).
  const [chargeAsk, setChargeAsk] = useState(false)
  // Store credit (Eddy, 2026-12-14): the picked customer's balance, read when
  // the Charge popup opens, and what the clerk chose to use of it. The card
  // dialogs that follow charge the total LESS that.
  const [creditBalance, setCreditBalance] = useState(0)
  const [creditUse, setCreditUse] = useState(0)
  // Charge → Card: the reader, or the card machine slip, before saving the sale.
  const [cardAsk, setCardAsk] = useState(false)
  // "Card reader" beside Save as layaway: the whole total straight to the
  // reader, no popup (Eddy, 2026-12-08).
  const [readerNow, setReaderNow] = useState(false)
  const canReaderNow = !!reader && !!onStartReaderCharge
  // The reader's share of a split: what it charges and the tenders before it.
  const [splitOnReader, setSplitOnReader] = useState<{ amount: number; json: string } | null>(null)
  const [scanQ, setScanQ] = useState<string>('')
  const [scanMsg, setScanMsg] = useState<string | null>(null)
  const [showPicker, setShowPicker] = useState(false)
  // The magnifier on an inventory line: that piece's details.
  const [infoItemId, setInfoItemId] = useState<string | null>(null)
  const [pickerSeed, setPickerSeed] = useState<string>('')
  // "Already in the cart — add another one?" popup.
  //   onYes       another unit of the same product is in stock
  //   onOverride  nothing left in stock, but this user may add it anyway
  //               (a line not linked to inventory — 'pos.out_of_stock')
  //   neither     nothing to add: OK only
  // inCart false = a product button tapped with zero stock (not a duplicate).
  const [dupAsk, setDupAsk] = useState<{
    name: string
    inCart: boolean
    onYes: (() => void) | null
    onOverride: (() => void) | null
  } | null>(null)

  const scanRef = useRef<HTMLInputElement>(null)

  // Refocus the scan input after every successful add (barcode-gun throughput).
  const focusScan = () => {
    // rAF so the DOM has settled after the state update re-render.
    // Never pull focus out of an open dialog (the "add another?" popup).
    requestAnimationFrame(() => {
      if (!document.querySelector('[role=dialog]')) scanRef.current?.focus()
    })
  }

  const subtotal = useMemo(
    () =>
      computeSubtotal(
        lines.map((l) => ({
          quantity: l.quantity,
          unit_price: l.unit_price,
          line_discount: l.line_discount,
        })),
      ),
    [lines],
  )

  // What the lines' own discounts took off (a price lowered in a Unit box):
  // shown in the totals as its own row, with the Subtotal BEFORE it (Eddy,
  // 2026-12-14). Display only — every amount charged still comes from
  // `totals`, whose subtotal is after item discounts, like the receipt's.
  const itemDiscounts = useMemo(() => itemDiscountTotal(lines), [lines])

  const taxFraction = exempt ? 0 : (parseFloat(taxPercent) || 0) / 100
  const discInputNum = parseFloat(discInput) || 0
  const discountDollars = Math.min(
    subtotal,
    Math.max(
      0,
      discMode === 'amt' ? r4(discInputNum) : r4((subtotal * discInputNum) / 100),
    ),
  )

  // While the Tax field shows the shop's own rate the sale is taxed by the
  // shop's tax lines, per-item caps included — the same arithmetic the
  // database runs (0095). A rate the clerk typed is charged flat; an exempt
  // sale is charged nothing.
  const totals = useMemo(
    () => computeCartTotals({ lines, discount: discountDollars, taxFraction, shop: exempt ? null : shopTax }),
    [lines, discountDollars, taxFraction, shopTax, exempt],
  )

  // ── Cart mutations ────────────────────────────────────────────────────
  function addInventoryLine(item: InventoryPickRow) {
    // Inventory rows are unique units (pawn forfeits / buys): the same unit
    // can never be qty 2. Ask instead, and offer the next unit of the same
    // product (same description + category) when one is in stock.
    if (lines.some((l) => l.inventory_item_id === item.id)) {
      const other = nextUnit(
        inventory.filter(
          (i) => i.category === item.category && matchKey(i.description) === matchKey(item.description),
        ),
        lines,
      )
      setDupAsk({
        name: item.description,
        inCart: true,
        onYes: other ? () => appendUnit(other) : null,
        onOverride: !other && canAddOutOfStock ? () => appendUnlinked(item.description, item.list_price) : null,
      })
      return
    }
    appendUnit(item)
  }

  /** Out of stock, added anyway: a custom line, never linked to a unit. */
  function appendUnlinked(name: string, price: number | null) {
    setLines((cur) => [...cur, unlinkedLine(name, price)])
    setScanMsg(null)
    focusScan()
  }

  function appendUnit(item: InventoryPickRow | QuickUnit) {
    setLines((cur) => {
      if (cur.some((l) => l.inventory_item_id === item.id)) return cur
      return [
        ...cur,
        {
          inventory_item_id: item.id,
          description: item.description,
          quantity: '1',
          unit_price: (item.list_price ?? 0).toFixed(2),
          line_discount: '0',
          sku: item.sku,
          list_price: (item.list_price ?? 0).toFixed(2),
        },
      ]
    })
    setScanMsg(null)
    focusScan()
  }

  function addCustomLine() {
    setLines((cur) => [
      ...cur,
      {
        inventory_item_id: null,
        description: '',
        quantity: '1',
        unit_price: '0',
        line_discount: '0',
        sku: null,
      },
    ])
  }

  function addQuickSaleLine(b: QuickSaleButton) {
    setScanMsg(null)
    if (b.kind === 'plain') {
      const add = () => {
        setLines((cur) => addQuickSale(cur, b))
        focusScan()
      }
      if (lines.some((l) => l.quick_sale_id === b.id))
        setDupAsk({ name: b.name, inCart: true, onYes: add, onOverride: null })
      else add()
      return
    }
    // Product button: the oldest unit not in the cart yet.
    const unit = nextUnit(b.units, lines)
    const already =
      b.units.some((u) => lines.some((l) => l.inventory_item_id === u.id)) ||
      lines.some((l) => l.inventory_item_id == null && l.description === b.name)
    if (unit && !already) {
      appendUnit(unit)
      return
    }
    // Price for an added-anyway line: the last unit's own price, else the
    // reference price saved with the button.
    const refPrice = b.units.at(-1)?.list_price ?? b.price
    setDupAsk({
      name: b.name,
      inCart: already,
      onYes: unit ? () => appendUnit(unit) : null,
      onOverride: !unit && canAddOutOfStock ? () => appendUnlinked(b.name, refPrice) : null,
    })
  }

  function updateLine(idx: number, patch: Partial<CartLineState>) {
    setLines((cur) => cur.map((l, i) => (i === idx ? { ...l, ...patch } : l)))
  }

  function removeLine(idx: number) {
    setLines((cur) => cur.filter((_, i) => i !== idx))
  }

  function stepQty(idx: number, delta: number) {
    setLines((cur) => {
      const next = cur
        .map((l, i) => {
          if (i !== idx) return l
          const q = (parseFloat(l.quantity) || 0) + delta
          // The price of each stays: a discounted line's discount follows.
          return withQuantity(l, String(q))
        })
        .filter((l) => (parseFloat(l.quantity) || 0) > 0)
      return next
    })
  }

  function clearCart() {
    if (lines.length > 0 && !confirm(ts.clearConfirm)) return
    setLines([])
    setScanMsg(null)
  }

  // ── Scan resolve ──────────────────────────────────────────────────────
  async function resolveScan() {
    const q = scanQ.trim()
    if (!q) return
    const ql = q.toLowerCase()

    // 1. Exact SKU match — the typed text, or what a tag's barcode means
    //    (a small tag carries only the number: 000123 → INV-000123).
    const parsed = parseScan(q)
    const parsedSku = parsed.kind === 'inventory' ? parsed.sku.toLowerCase() : null
    const exact = inventory.find((i) => {
      const s = i.sku.toLowerCase()
      return s === ql || s === parsedSku
    })
    if (exact) {
      addInventoryLine(exact)
      setScanQ('')
      return
    }

    // A pickup QR / WO- number (the ready-for-pickup email) is an order, not
    // a piece: say which one, the sale stays as it is.
    if (parsed.kind === 'online_order') {
      const hit = await resolveScanAction(q)
      if (hit.kind === 'online_order') {
        setScanMsg(t.tags.scan.onlineOrder.replace('{number}', hit.orderNumber))
        setScanQ('')
        return
      }
    }

    // 1b. Not in the loaded list (older stock, or not sellable), or an RFID
    //     tag (patches/0261 — the server asks the tag table first): ask the
    //     server for the exact code before falling back to text search.
    if (parsed.kind === 'inventory' || parsed.kind === 'rfid') {
      const hit = await resolveScanAction(q)
      // A reader repeats itself: another read of a piece already in the
      // cart is ignored, never a second line or a question.
      if (hit.kind === 'inventory' && hit.viaTag && lines.some((l) => l.inventory_item_id === hit.id)) {
        setScanQ('')
        return
      }
      if (hit.kind === 'collateral') {
        setScanMsg(t.tags.scan.pledged.replace('{code}', `${hit.ticketNumber}-${hit.position}`))
        setScanQ('')
        return
      }
      if (hit.kind === 'none' && hit.tag) {
        setScanMsg(
          hit.tag.status === 'unknown'
            ? t.tags.scan.tagUnknown
            : t.tags.scan.tagRetired.replace(
                '{reason}',
                hit.tag.reason ? t.tags.rfid.retireReasons[hit.tag.reason] : t.tags.rfid.retireReasons.manual,
              ),
        )
        setScanQ('')
        return
      }
      if (hit.kind === 'inventory') {
        if (hit.viaTag) setScanQ('')
        if (hit.status === 'available') {
          addInventoryLine({
            id: hit.id,
            sku: hit.sku,
            description: hit.description,
            list_price: hit.list_price,
            category: hit.category,
          })
          setScanQ('')
        } else {
          setScanMsg(
            t.tags.scan.notSellable
              .replace('{code}', hit.sku)
              .replace('{status}', statusLabel(hit.status)),
          )
        }
        return
      }
    }
    // 2. Partial name/SKU match.
    const hits = inventory.filter(
      (i) =>
        i.sku.toLowerCase().includes(ql) ||
        i.description.toLowerCase().includes(ql),
    )
    if (hits.length === 1) {
      addInventoryLine(hits[0])
      setScanQ('')
      return
    }
    if (hits.length > 1) {
      // Hand off to the searchable picker, pre-seeded with the query.
      setPickerSeed(q)
      setShowPicker(true)
      setScanQ('')
      return
    }
    // 3. No hit — inline message, cart unchanged.
    setScanMsg(ts.noItemFound.replace('{q}', q))
  }

  /** The Add button: resolve what was typed, or browse inventory when empty. */
  function onAddClick() {
    if (scanQ.trim()) {
      void resolveScan()
      return
    }
    setPickerSeed('')
    setShowPicker(true)
  }

  function statusLabel(s: string): string {
    switch (s) {
      case 'held': return t.inventory.statusHeld
      case 'sold': return t.inventory.statusSold
      case 'scrapped': return t.inventory.statusScrapped
      case 'transferred': return t.inventory.transferringBadge
      case 'returned': return t.inventory.statusReturned
      case 'used_in_repair': return t.inventory.statusUsedInRepair
      default: return t.inventory.statusAvailable
    }
  }

  const canSubmit = !busy && lines.length > 0
  const taxRateForSubmit = String(taxFraction)
  const exemptForSubmit: TaxExemption | null = exempt
    ? { reason: exemptReason, certificate: exemptCert.trim() || null }
    : null
  const discountForSubmit = discountDollars.toFixed(2)
  const showQuickSales = quickSales.length > 0 || canEditQuickSales
  const tiles = quickSaleLayout === 'tiles' && showQuickSales

  /**
   * One quick sale button. Product buttons show the next unit's price and
   * what is left; with nothing left (in stock or outside the cart) they grey
   * out — managers and up can still tap it (they get the "add anyway" popup).
   * 'pill' = the row above the cart; 'tile' = a big button in the left column.
   */
  function quickButton(b: QuickSaleButton, look: 'pill' | 'tile') {
    const left = b.kind === 'product' ? unitsLeft(b.units, lines) : null
    const price = b.kind === 'plain' ? b.price : nextUnit(b.units, lines)?.list_price ?? null
    const empty = b.kind === 'product' && b.units.length === 0 && !canAddOutOfStock
    const leftText =
      left != null ? (left > 0 ? t.quickSale.unitsLeft.replace('{count}', String(left)) : t.quickSale.noneLeft) : null
    if (look === 'tile') {
      return (
        <button
          key={b.id}
          type="button"
          disabled={empty}
          onClick={() => addQuickSaleLine(b)}
          className={`flex min-h-24 flex-col items-center justify-center gap-1 rounded-xl border-2 border-border bg-card px-2 py-3 text-center transition-colors hover:border-blue disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-border ${FOCUS}`}
        >
          <span className="line-clamp-2 text-sm font-bold leading-tight text-foreground">{b.name}</span>
          {price != null ? <span className="font-mono text-base font-semibold text-foreground">{fmtMoney(price)}</span> : null}
          {leftText ? <span className="text-xs font-medium text-muted">{leftText}</span> : null}
        </button>
      )
    }
    return (
      <button
        key={b.id}
        type="button"
        disabled={empty}
        onClick={() => addQuickSaleLine(b)}
        className={`h-11 rounded-full border border-border bg-background px-4 text-sm font-semibold text-foreground transition-colors hover:border-blue disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-border ${FOCUS}`}
      >
        {b.name}
        {price != null ? (
          <>
            {' · '}
            <span className="font-mono">{fmtMoney(price)}</span>
          </>
        ) : null}
        {leftText ? <span className="ml-1.5 text-xs font-medium text-muted">{leftText}</span> : null}
      </button>
    )
  }

  const editQuickSalesLink = canEditQuickSales ? (
    <Link
      href="/settings/quick-sale"
      className={`inline-flex h-11 items-center px-2 text-sm font-semibold text-blue hover:text-blue-2 hover:underline ${FOCUS}`}
    >
      {t.quickSale.editButtons}
    </Link>
  ) : null

  return (
    // As tall as the window, the checkout bar docked at the bottom (sticky:
    // a long cart scrolls behind it) — Eddy, 2026-12-09.
    <div className="flex min-h-[calc(100dvh-6rem)] flex-col gap-4">
      {error && isCardIdRefusal(error) ? (
        <div className="mb-3">
          <CardIdNotice code={error} />
        </div>
      ) : error ? (
        <div className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      {/* ── Action row ─────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[260px] flex-1">
          <MagnifyingGlass
            size={20}
            weight="bold"
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            ref={scanRef}
            type="text"
            value={scanQ}
            autoFocus
            onChange={(e) => {
              setScanQ(e.target.value)
              if (scanMsg) setScanMsg(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void resolveScan()
              }
            }}
            placeholder={ts.scanPlaceholder}
            aria-label={ts.scanPlaceholder}
            className={`h-[52px] w-full rounded-md border-2 border-blue bg-card pl-12 pr-24 text-base font-semibold text-foreground outline-none placeholder:font-medium placeholder:text-muted ${FOCUS}`}
          />
          <button
            type="button"
            onClick={onAddClick}
            className={`absolute right-1.5 top-1/2 h-11 -translate-y-1/2 rounded-md bg-gold px-4 text-sm font-bold text-navy transition-colors hover:bg-gold-2 ${FOCUS}`}
          >
            {ts.add}
          </button>
        </div>
        <button type="button" onClick={addCustomLine} className={`${OUTLINE_BTN} text-foreground`}>
          <Plus size={16} weight="bold" />
          {ts.addCustomLine}
        </button>
        <button type="button" onClick={() => setShowReturnFind(true)} className={`${OUTLINE_BTN} text-foreground`}>
          <ArrowCounterClockwise size={16} weight="bold" />
          {t.pos.returnFind.button}
        </button>
        <button type="button" onClick={clearCart} className={`${OUTLINE_BTN} text-danger`}>
          {ts.clear}
        </button>
      </div>
      {showReturnFind ? <FindReturnSaleDialog onClose={() => setShowReturnFind(false)} /> : null}
      {scanMsg ? (
        <p className="-mt-2 text-xs font-medium text-danger">{scanMsg}</p>
      ) : null}

      {/* ── Quick sale (row layout) ────────────────────────────────────── */}
      {showQuickSales && !tiles ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className={`${LABEL} mr-1`}>{t.quickSale.label}</span>
          {quickSales.map((b) => quickButton(b, 'pill'))}
          {editQuickSalesLink}
        </div>
      ) : null}

      {/* Tiles layout: the buttons in a column left of the cart, above the
          Customer box (Eddy, 2026-11-28). On a narrow screen they sit above. */}
      <div className={tiles ? 'flex min-h-[240px] flex-1 flex-col gap-4 lg:flex-row' : 'contents'}>
      {tiles ? (
        <aside aria-label={t.quickSale.label} className="flex shrink-0 flex-col gap-2 lg:w-[340px]">
          <span className={LABEL}>{t.quickSale.label}</span>
          <div className="grid grid-cols-3 content-start gap-2 sm:grid-cols-4 lg:max-h-[calc(100dvh-24rem)] lg:grid-cols-2 lg:overflow-y-auto">
            {quickSales.map((b) => quickButton(b, 'tile'))}
          </div>
          {editQuickSalesLink}
        </aside>
      ) : null}

      {/* ── Line items ─────────────────────────────────────────────────── */}
      {/* inline-size containment: the wide table scrolls inside this box
          instead of widening the page on a phone. */}
      <div className="min-h-[240px] flex-1 overflow-x-auto rounded-lg border border-border bg-card [contain:inline-size]">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead className="bg-background">
            <tr className="border-b border-border">
              <th className={`${LABEL} w-12 px-4 py-3 text-left`}>{ts.colNo}</th>
              <th className={`${LABEL} px-4 py-3 text-left`}>{t.pos.cart.sku}</th>
              <th className={`${LABEL} px-4 py-3 text-left`}>{ts.colItem}</th>
              <th className={`${LABEL} px-4 py-3 text-right`}>{t.pos.cart.qty}</th>
              <th className={`${LABEL} px-4 py-3 text-right`}>{ts.colUnit}</th>
              <th className={`${LABEL} px-4 py-3 text-right`}>{ts.colAmount}</th>
              <th className="w-28 px-4 py-3">
                <span className="sr-only">{ts.removeItem}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-muted">
                  {ts.emptyLedger}
                </td>
              </tr>
            ) : (
              lines.map((l, i) => {
                const isInventory = !!l.inventory_item_id
                const lineDiscount = parseFloat(l.line_discount) || 0
                const lineTotal = computeLineTotal({
                  quantity: l.quantity,
                  unit_price: l.unit_price,
                  line_discount: l.line_discount,
                })
                return (
                  <tr key={i} className="border-b border-border last:border-b-0">
                    <td className="px-4 py-4 font-mono text-muted">{i + 1}</td>
                    <td className="px-4 py-4 font-mono text-foreground">
                      {isInventory ? l.sku : <span className="text-muted">{ts.customLine}</span>}
                    </td>
                    <td className="px-4 py-4">
                      {isInventory ? (
                        <span className="flex items-center gap-3">
                          {l.inventory_item_id ? (
                            <CartLinePhotos itemId={l.inventory_item_id} description={l.description} />
                          ) : null}
                          <span className="font-semibold text-foreground">{l.description}</span>
                        </span>
                      ) : (
                        <input
                          type="text"
                          value={l.description}
                          onChange={(e) => updateLine(i, { description: e.target.value })}
                          placeholder={t.pos.cart.itemDescription}
                          aria-label={t.pos.cart.itemDescription}
                          className={`h-11 w-full min-w-[180px] rounded-md border border-border bg-card px-3 font-semibold text-foreground outline-none focus:border-blue ${FOCUS}`}
                        />
                      )}
                    </td>
                    <td className="px-4 py-4 text-right">
                      {/* Unique units are locked at 1; custom lines step. */}
                      {isInventory ? (
                        <span className="font-mono font-semibold text-foreground">1</span>
                      ) : (
                        <span className="inline-flex items-center overflow-hidden rounded-md border border-border">
                          <button
                            type="button"
                            onClick={() => stepQty(i, -1)}
                            aria-label={ts.qtyDecrease}
                            className={`grid h-11 w-11 place-items-center text-foreground hover:bg-background ${FOCUS}`}
                          >
                            <Minus size={14} weight="bold" />
                          </button>
                          <span className="w-9 text-center font-mono font-semibold">
                            {parseFloat(l.quantity) || 0}
                          </span>
                          <button
                            type="button"
                            onClick={() => stepQty(i, 1)}
                            aria-label={ts.qtyIncrease}
                            className={`grid h-11 w-11 place-items-center text-foreground hover:bg-background ${FOCUS}`}
                          >
                            <Plus size={14} weight="bold" />
                          </button>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-right">
                      {l.list_price != null ? (
                        // A line that came with a price — an inventory piece or
                        // a quick sale button — typed in place (Eddy,
                        // 2026-12-14): a lower price is this line's discount.
                        <span className="inline-flex flex-col items-end gap-1">
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            inputMode="decimal"
                            value={l.price_typed ?? chargedPrice(l).toFixed(2)}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) =>
                              updateLine(i, {
                                price_typed: e.target.value,
                                ...priceEdit(l.list_price ?? l.unit_price, e.target.value, l.quantity),
                              })
                            }
                            onBlur={() => updateLine(i, { price_typed: undefined })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.currentTarget.blur()
                            }}
                            aria-label={t.pos.cart.unitPrice}
                            className={`${SMALL_INPUT} w-28`}
                          />
                          {lineDiscount > 0 ? (
                            <span className="whitespace-nowrap text-xs text-muted">
                              {t.pos.cart.listPriceDiscount
                                .replace('{price}', fmtMoney(parseFloat(l.unit_price) || 0))
                                .replace('{discount}', fmtMoney(lineDiscount))}
                            </span>
                          ) : null}
                        </span>
                      ) : (
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={l.unit_price}
                          onChange={(e) => updateLine(i, { unit_price: e.target.value })}
                          aria-label={t.pos.cart.unitPrice}
                          className={`${SMALL_INPUT} w-28`}
                        />
                      )}
                    </td>
                    <td className="px-4 py-4 text-right font-mono font-semibold text-foreground">
                      {fmtMoney(lineTotal)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-4 text-right">
                      {l.inventory_item_id ? (
                        <button
                          type="button"
                          onClick={() => setInfoItemId(l.inventory_item_id)}
                          aria-label={t.pos.itemInfo.details}
                          title={t.pos.itemInfo.details}
                          className={`inline-grid h-11 w-11 place-items-center rounded-md text-muted hover:bg-blue/10 hover:text-blue ${FOCUS}`}
                        >
                          <MagnifyingGlass size={16} weight="bold" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => removeLine(i)}
                        aria-label={ts.removeItem}
                        className={`inline-grid h-11 w-11 place-items-center rounded-md text-muted hover:bg-danger/10 hover:text-danger ${FOCUS}`}
                      >
                        <Trash size={16} weight="bold" />
                      </button>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      </div>

      {/* ── Checkout bar ───────────────────────────────────────────────── */}
      <div className="sticky bottom-0 z-10 mt-auto bg-background pb-2 pt-2">
      <div className="grid grid-cols-1 rounded-lg border border-foreground bg-card md:grid-cols-2 xl:grid-cols-[minmax(240px,1fr)_minmax(340px,1.4fr)_minmax(240px,1fr)]">
        {/* a. Customer */}
        <div className="space-y-2 border-border p-4">
          <div className={LABEL}>{ts.customer}</div>
          <CustomerPicker
            ref={customerPickerRef}
            name="customer_id"
            alertKind={['sale', 'layaway']}
            initialCustomerId={initialCustomerId ?? null}
            onChange={(c) => setCustomerId(c?.id ?? null)}
            // Their purchases and layaways, under the picked customer.
            afterSelected={customerId ? <CustomerSalesHistory customerId={customerId} /> : null}
            // Shown while searching; once a customer is picked the X clears it.
            trailing={customerId ? null : (
              <button
                type="button"
                onClick={() => setShowCustomerModal(true)}
                aria-label={t.pawn.new_.newCustomerShort}
                title={t.pawn.new_.newCustomerShort}
                className={`grid w-12 shrink-0 place-items-center rounded-xl border-2 border-border bg-background text-foreground transition-colors hover:bg-background ${FOCUS}`}
              >
                <Plus size={16} weight="bold" />
              </button>
            )}
          />
          <QuickCustomerModal
            open={showCustomerModal}
            onClose={() => setShowCustomerModal(false)}
            // A sale or a layaway needs no address (Eddy, 2026-12-14).
            addressRequired={false}
            onCreated={(c) => {
              customerPickerRef.current?.set(c)
              setCustomerId(c.id)
            }}
          />
          <button
            type="button"
            onClick={() => setShowNote((s) => !s)}
            className={`inline-flex h-11 items-center text-sm font-semibold text-blue hover:text-blue-2 hover:underline ${FOCUS}`}
          >
            {ts.addNote}
          </button>
          {showNote ? (
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={ts.noteLabel}
              aria-label={ts.noteLabel}
              className={`block w-full rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-blue ${FOCUS}`}
            />
          ) : null}
        </div>

        {/* b. Totals */}
        <div className="space-y-1 border-t border-border p-4 md:border-l md:border-t-0">
          <div className="flex min-h-11 items-center justify-between text-sm">
            <span className="font-semibold text-muted">{ts.subtotal}</span>
            <span className="shrink-0 whitespace-nowrap font-mono font-semibold text-foreground">{fmtMoney(r4(totals.subtotal + itemDiscounts))}</span>
          </div>
          {itemDiscounts > 0 ? (
            <div className="flex min-h-11 items-center justify-between text-sm">
              <span className="font-semibold text-muted">{ts.itemDiscounts}</span>
              <span className="shrink-0 whitespace-nowrap font-mono font-semibold text-foreground">−{fmtMoney(itemDiscounts)}</span>
            </div>
          ) : null}
          <div className="flex min-h-11 items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2 font-semibold text-muted">
              {ts.discount}
              <span className="inline-flex overflow-hidden rounded-md border border-border">
                {(['amt', 'pct'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDiscMode(m)}
                    aria-pressed={discMode === m}
                    className={`h-11 w-9 text-sm font-bold ${
                      discMode === m ? 'bg-foreground text-white' : 'bg-card text-foreground hover:bg-background'
                    } ${FOCUS}`}
                  >
                    {m === 'amt' ? '$' : '%'}
                  </button>
                ))}
              </span>
              <input
                type="number"
                step="0.01"
                min={0}
                value={discInput}
                onChange={(e) => setDiscInput(e.target.value)}
                inputMode="decimal"
                aria-label={ts.discount}
                className={`${SMALL_INPUT} w-[4.5rem]`}
              />
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono font-semibold text-foreground">−{fmtMoney(totals.discount)}</span>
          </div>
          <div className="flex min-h-11 items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2 font-semibold text-muted">
              {ts.tax}
              <span className="inline-flex items-center gap-1">
                <input
                  type="number"
                  step="0.001"
                  min={0}
                  max={100}
                  value={exempt ? '0' : taxPercent}
                  onChange={(e) => setTaxPercent(e.target.value)}
                  disabled={exempt}
                  aria-label={ts.taxRate}
                  className={`${SMALL_INPUT} w-[4.5rem] disabled:cursor-not-allowed disabled:opacity-45`}
                />
                %
              </span>
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono font-semibold text-foreground">{fmtMoney(totals.tax)}</span>
          </div>
          {/* Tax exempt, and beside it why no tax is charged (kept on the
              sale and printed on the receipt). */}
          <div className="flex min-h-11 items-center gap-3">
            <label className="flex shrink-0 cursor-pointer items-center gap-2 text-sm font-semibold text-foreground">
              <input
                type="checkbox"
                checked={exempt}
                onChange={(e) => setExempt(e.target.checked)}
                className={`h-5 w-5 rounded border-border ${FOCUS}`}
              />
              {tx.label}
            </label>
            {exempt ? (
              <select
                value={exemptReason}
                onChange={(e) => {
                  if (isTaxExemptReason(e.target.value)) setExemptReason(e.target.value)
                }}
                aria-label={tx.reason}
                className={`h-11 min-w-0 flex-1 rounded-md border border-border bg-card px-2.5 text-sm text-foreground outline-none focus:border-blue ${FOCUS}`}
              >
                {TAX_EXEMPT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {tx.reasons[r]}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
          {exempt ? (
            <div className="grid grid-cols-1 gap-2">
              <input
                type="text"
                value={exemptCert}
                onChange={(e) => setExemptCert(e.target.value)}
                maxLength={TAX_EXEMPT_CERTIFICATE_MAX}
                placeholder={tx.certificatePlaceholder}
                aria-label={tx.certificate}
                autoComplete="off"
                className={`h-11 min-w-0 rounded-md border border-border bg-card px-2.5 font-mono text-sm text-foreground outline-none focus:border-blue ${FOCUS}`}
              />
            </div>
          ) : null}
          {/* What the shop's rate is made of — hidden once the clerk changes it. */}
          {shopTax && totals.mode === 'shop' ? (
            <p className="text-xs text-muted">
              {taxBreakdown(shopTax.rates, (cap) => t.salesTax.capNote.replace('{amount}', fmtMoney(cap)))}
            </p>
          ) : null}
        </div>

        {/* c. Total + actions. How it is paid is chosen in the Charge popup. */}
        <div className="space-y-2 border-t border-border p-4 md:col-span-2 xl:col-span-1 xl:border-l xl:border-t-0">
          <div className={LABEL}>{ts.totalDue}</div>
          <div className="font-mono text-[40px] font-bold leading-none tabular-nums text-foreground">
            {fmtMoney(totals.total)}
          </div>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => {
              setCreditUse(0)
              setCreditBalance(0)
              setChargeAsk(true)
              if (customerId) {
                const asked = customerId
                void saleStoreCreditAction(asked).then(
                  (r) => setCreditBalance(r.balance),
                  () => undefined,
                )
              }
            }}
            className={`flex h-14 w-full items-center justify-center rounded-md bg-gold text-[17px] font-bold text-navy transition-colors hover:bg-gold-2 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS}`}
          >
            {ts.charge.replace('{amount}', fmtMoney(totals.total))}
          </button>
          <div className={canReaderNow ? 'grid grid-cols-2 gap-2' : ''}>
            {canReaderNow ? (
              <button
                type="button"
                disabled={!canSubmit || !(totals.total > 0)}
                onClick={() => {
                  setCreditUse(0)
                  setReaderNow(true)
                }}
                className={`${OUTLINE_BTN} w-full justify-center whitespace-nowrap px-2! text-foreground`}
              >
                <CreditCard size={16} weight="bold" />
                {t.pos.card.modeReader}
              </button>
            ) : null}
            <button
              type="button"
              disabled={!canSubmit || layawayDisabled}
              onClick={() =>
                onSaveAsLayaway(customerId, lines, taxRateForSubmit, discountForSubmit, notes, exemptForSubmit)
              }
              className={`${OUTLINE_BTN} w-full justify-center whitespace-nowrap px-2! text-foreground`}
            >
              {ts.saveAsLayaway}
            </button>
          </div>
        </div>
      </div>
      </div>

      {chargeAsk ? (
        <SaleChargeDialog
          total={totals.total}
          busy={busy}
          paymentTypes={paymentTypes}
          readerAvailable={!!reader && !!onStartReaderCharge}
          storeCreditBalance={customerId ? creditBalance : 0}
          onCancel={() => setChargeAsk(false)}
          onChoose={(c, credit) => {
            setChargeAsk(false)
            setCreditUse(credit)
            if (c.kind === 'card') setCardAsk(true)
            else if (c.kind === 'tenders_then_reader') setSplitOnReader({ amount: c.rest, json: c.json })
            else if (c.kind === 'tenders')
              onSubmitSale(customerId, lines, taxRateForSubmit, discountForSubmit, notes, exemptForSubmit, 'split', undefined, c.json, credit)
            else onSubmitSale(customerId, lines, taxRateForSubmit, discountForSubmit, notes, exemptForSubmit, 'cash', undefined, undefined, credit)
          }}
        />
      ) : null}

      {splitOnReader ? (
        <CardChargeDialog
          total={splitOnReader.amount}
          busy={busy}
          reader={reader}
          readerOnly
          testMode={stripeTestMode}
          onNotPaid={onReaderNotPaid}
          onCancel={() => setSplitOnReader(null)}
          onRecord={() => undefined}
          onStartReader={() =>
            onStartReaderCharge
              ? onStartReaderCharge(customerId, lines, taxRateForSubmit, discountForSubmit, notes, exemptForSubmit, splitOnReader.json, creditUse)
              : Promise.resolve({ ok: false, error: 'readerNotPaired' } as const)
          }
          onReaderApproved={(r) => {
            setSplitOnReader(null)
            onReaderApproved?.(r)
          }}
          onOpenSale={(saleId) => {
            setSplitOnReader(null)
            onOpenSale?.(saleId)
          }}
        />
      ) : null}

      {readerNow ? (
        <CardChargeDialog
          total={totals.total}
          busy={busy}
          reader={reader}
          readerOnly
          autoStart
          testMode={stripeTestMode}
          onNotPaid={onReaderNotPaid}
          onCancel={() => setReaderNow(false)}
          onRecord={() => undefined}
          onStartReader={() =>
            onStartReaderCharge
              ? onStartReaderCharge(customerId, lines, taxRateForSubmit, discountForSubmit, notes, exemptForSubmit)
              : Promise.resolve({ ok: false, error: 'readerNotPaired' } as const)
          }
          onReaderApproved={(r) => {
            setReaderNow(false)
            onReaderApproved?.(r)
          }}
          onOpenSale={(saleId) => {
            setReaderNow(false)
            onOpenSale?.(saleId)
          }}
        />
      ) : null}

      {cardAsk ? (
        <CardChargeDialog
          total={Math.round((totals.total - creditUse) * 100) / 100}
          busy={busy}
          reader={onStartReaderCharge ? reader : null}
          testMode={stripeTestMode}
          onNotPaid={onReaderNotPaid}
          onCancel={() => setCardAsk(false)}
          onRecord={(slip) => {
            setCardAsk(false)
            onSubmitSale(customerId, lines, taxRateForSubmit, discountForSubmit, notes, exemptForSubmit, 'card', slip, undefined, creditUse)
          }}
          onStartReader={() =>
            onStartReaderCharge
              ? onStartReaderCharge(customerId, lines, taxRateForSubmit, discountForSubmit, notes, exemptForSubmit, undefined, creditUse)
              : Promise.resolve({ ok: false, error: 'readerNotPaired' } as const)
          }
          onReaderApproved={(r) => {
            setCardAsk(false)
            onReaderApproved?.(r)
          }}
          onOpenSale={(saleId) => {
            setCardAsk(false)
            onOpenSale?.(saleId)
          }}
        />
      ) : null}

      {dupAsk ? (
        <Modal
          title={dupAsk.inCart ? ts.alreadyInCart : ts.outOfStock}
          onClose={() => {
            setDupAsk(null)
            focusScan()
          }}
        >
          <p className="text-sm text-foreground">
            {(dupAsk.onYes
              ? ts.dupAddAnother
              : dupAsk.inCart
                ? ts.dupNoneLeft
                : ts.outOfStockMsg
            ).replace('{name}', dupAsk.name)}
          </p>
          {dupAsk.onOverride ? <p className="mt-2 text-sm text-muted">{ts.addAnywayHelp}</p> : null}
          <Footer>
            {dupAsk.onOverride ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setDupAsk(null)
                    focusScan()
                  }}
                  className={`${OUTLINE_BTN} text-foreground`}
                >
                  {ts.dupNo}
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    const add = dupAsk.onOverride
                    setDupAsk(null)
                    add?.()
                  }}
                  className={`h-11 rounded-md bg-gold px-5 text-sm font-bold text-navy transition-colors hover:bg-gold-2 ${FOCUS}`}
                >
                  {ts.addAnyway}
                </button>
              </>
            ) : dupAsk.onYes ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setDupAsk(null)
                    focusScan()
                  }}
                  className={`${OUTLINE_BTN} text-foreground`}
                >
                  {ts.dupNo}
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    const yes = dupAsk.onYes
                    setDupAsk(null)
                    yes?.()
                    focusScan()
                  }}
                  className={`h-11 rounded-md bg-gold px-5 text-sm font-bold text-navy transition-colors hover:bg-gold-2 ${FOCUS}`}
                >
                  {ts.dupYes}
                </button>
              </>
            ) : (
              <button
                type="button"
                autoFocus
                onClick={() => {
                  setDupAsk(null)
                  focusScan()
                }}
                className={`h-11 rounded-md bg-gold px-5 text-sm font-bold text-navy transition-colors hover:bg-gold-2 ${FOCUS}`}
              >
                {ts.dupOk}
              </button>
            )}
          </Footer>
        </Modal>
      ) : null}

      {infoItemId ? <CartItemInfoDialog itemId={infoItemId} onClose={() => setInfoItemId(null)} /> : null}

      {showPicker ? (
        <AddInventoryItemDialog
          items={inventory}
          initialQuery={pickerSeed}
          onClose={() => {
            setShowPicker(false)
            focusScan()
          }}
          onPick={addInventoryLine}
        />
      ) : null}
    </div>
  )
}

function fmtMoney(v: number): string {
  if (!isFinite(v)) return '—'
  return v.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  })
}
