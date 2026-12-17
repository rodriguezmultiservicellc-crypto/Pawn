'use client'

import { createContext, useContext, useState } from 'react'
import { flushSync } from 'react-dom'
import { Sparkle, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { CommissionField } from '@/components/consignment/CommissionField'
import { priceFromCost } from '@/lib/custom-quotes/math'
import {
  COATINGS,
  isSolidMetal,
  purityAfterMetalChange,
  type Coating,
} from '@/lib/spot-prices/purity'
import { PurityField } from '@/components/pawn/PurityField'
import { CustomFieldsEditor } from './CustomFieldsEditor'
import type { CustomField } from '@/lib/inventory/custom-fields'
import {
  inventoryCategoryOptions,
  inventoryLocationOptions,
  inventoryMetalOptions,
} from './options'
import { formatMoney } from '@/lib/format/money'
import { linkedWeight } from '@/lib/bench/weight'
import { codeKey, type TrayOption } from '@/lib/floor-plan/model'
import type {
  InventoryCategory,
  InventoryLocation,
  InventorySource,
  InventoryStatus,
  MetalType,
} from '@/types/database-aliases'

export type InventoryCondition = 'new' | 'used' | 'restored' | 'vintage' | 'antique'
export const INVENTORY_CONDITIONS: ReadonlyArray<InventoryCondition> = [
  'new',
  'used',
  'restored',
  'vintage',
  'antique',
]

/** Suggestions for the free-text finish field (brief Phase 4.2). */
const FINISH_SUGGESTIONS = [
  'polished',
  'matte',
  'brushed',
  'hammered',
  'diamond-cut',
  'rhodium',
  'satin',
  'florentine',
  'sandblasted',
  'two-tone',
] as const

export type InventoryFieldValues = {
  sku: string | null
  description: string
  category: InventoryCategory
  brand: string | null
  model: string | null
  serial_number: string | null
  metal: MetalType | null
  karat: string | null
  weight_grams: string | null
  weight_dwt: string | null
  // patches/0067
  condition: InventoryCondition | null
  coating: Coating
  finish: string | null
  /** patches/0090 */
  jewelry_size: string | null
  shelf_location: string | null
  legacy_code: string | null
  wholesale_price: string | null
  cost_basis: string
  list_price: string | null
  sale_price: string | null
  source: InventorySource
  source_vendor: string | null
  acquired_at: string
  acquired_cost: string | null
  hold_until: string | null
  location: InventoryLocation
  status: InventoryStatus
  notes: string | null
  staff_memo: string | null
  /** patches/0221 — shown on the online store only. */
  online_description: string | null
  tags: string[]
  /** patches/0167 */
  tiktok_url: string | null
  instagram_url: string | null
  is_hidden_from_catalog: boolean
  layaway_allowed: boolean
  consignor_id: string | null
  consignment_commission_pct: string | null
  consignment_min_price: string | null
  consignment_expires_on: string | null
  /** patches/0285 — the staff's own label / value boxes. */
  custom_fields: CustomField[]
}

export function emptyInventoryItem(): InventoryFieldValues {
  return {
    sku: null,
    description: '',
    category: 'other',
    brand: null,
    model: null,
    serial_number: null,
    metal: null,
    karat: null,
    weight_grams: null,
    weight_dwt: null,
    condition: null,
    coating: 'none',
    finish: null,
    jewelry_size: null,
    shelf_location: null,
    legacy_code: null,
    wholesale_price: null,
    cost_basis: '0',
    list_price: null,
    sale_price: null,
    source: 'bought',
    source_vendor: null,
    acquired_at: new Date().toISOString().slice(0, 10),
    acquired_cost: null,
    hold_until: null,
    location: 'case',
    status: 'available',
    notes: null,
    staff_memo: null,
    online_description: null,
    tags: [],
    tiktok_url: null,
    instagram_url: null,
    is_hidden_from_catalog: false,
    layaway_allowed: true, // new pieces start "Layaway OK" (patches/0219)
    consignor_id: null,
    consignment_commission_pct: null,
    consignment_min_price: null,
    consignment_expires_on: null,
    custom_fields: [],
  }
}

export type ConsignorOption = { id: string; label: string }

/** What only the item page's two-column layout needs (`layout="detail"`). */
export type InventoryDetailSlots = {
  /** Photos card (left column, first). Holds no <form> and no named input. */
  photos: React.ReactNode
  /** Stones list + add row, under the metal fields. Holds no <form>. */
  stones: React.ReactNode
  /** Full melt (USD) of the SAVED item, or null when it cannot be worked out. */
  meltFullValue: number | null
  /** The melt value block at the foot of Pricing. */
  meltBlock: React.ReactNode
  /** The eBay row, last in Selling channels. */
  ebayRow: React.ReactNode
  /** "Spot when added" (patches/0285), under Sourcing; null = nothing to show. */
  spotAtAdd: React.ReactNode
  /** Cards right under Pricing (RFID tag, sales channels). No <form>, no named input. */
  railAfterPricing?: React.ReactNode
}

/** Margin at list in whole cents; null unless list and cost are both above 0. */
export function marginAtList(list: string, cost: string): { cents: number; pct: number } | null {
  const l = Math.round(parseFloat(list) * 100)
  const c = Math.round(parseFloat(cost) * 100)
  if (!Number.isFinite(l) || !Number.isFinite(c) || l <= 0 || c <= 0) return null
  return { cents: l - c, pct: Math.round(((l - c) / l) * 100) }
}

/** How far (whole cents) the list price is under the full melt; null when it is not. */
export function belowMeltBy(list: string, fullMelt: number | null): number | null {
  if (fullMelt == null || !(fullMelt > 0)) return null
  const l = Math.round(parseFloat(list) * 100)
  if (!Number.isFinite(l) || l <= 0) return null
  const m = Math.round(fullMelt * 100)
  return l < m ? m - l : null
}

type Look = 'stack' | 'detail'
const LookContext = createContext<Look>('stack')

/** Field grid of the detail layout: as many 200 px+ columns as fit. */
const DETAIL_GRID =
  'grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-x-4 gap-y-3.5'

export function InventoryFormFields({
  initial,
  fieldError,
  isEdit = false,
  consignmentEnabled = false,
  consignors = [],
  defaultCommissionPct = 0.2,
  targetMarginPct = 0.5,
  layout = 'stack',
  detail,
  customFieldLabels = [],
  trays = [],
}: {
  initial?: InventoryFieldValues
  fieldError?: (key: string) => string | undefined
  isEdit?: boolean
  /** Tenant has consignment switched on (settings.consignment_enabled). */
  consignmentEnabled?: boolean
  consignors?: ConsignorOption[]
  /** settings.consignment_default_commission_pct, as a fraction. */
  defaultCommissionPct?: number
  /** settings.inventory_target_margin_pct, as a fraction — "Suggest price". */
  targetMarginPct?: number
  /** 'stack' = one column (new item); 'detail' = the item page's two columns. */
  layout?: Look
  /** Required with layout="detail". */
  detail?: InventoryDetailSlots
  /** Labels the store already used in custom fields, most used first. */
  customFieldLabels?: string[]
  /** The store's floor plan trays (patches/0304). Empty = no drawing: the
   *  Shelf / tray box stays free text. */
  trays?: TrayOption[]
}) {
  const { t } = useI18n()
  const v = initial ?? emptyInventoryItem()
  const isDetail = layout === 'detail' && detail != null

  // Location + Shelf / tray, driven together when the store has a floor plan
  // (patches/0304): a tray belongs to one Location. The server puts a piece
  // in the tray its text names anyway (placeOnPlan).
  const [placeLoc, setPlaceLoc] = useState<string>(v.location)
  const startTray = trays.find(
    (tr) => tr.location === v.location && codeKey(tr.code) === codeKey(v.shelf_location ?? ''),
  )
  const [shelf, setShelf] = useState<string>(startTray?.code ?? v.shelf_location ?? '')
  const [shelfMode, setShelfMode] = useState<'none' | 'tray' | 'other'>(
    startTray ? 'tray' : (v.shelf_location ?? '').trim() ? 'other' : 'none',
  )
  const [tags, setTags] = useState<string[]>(v.tags)
  const [tagInput, setTagInput] = useState('')
  // Sourcing drives whether the consignment block exists at all.
  const [source, setSource] = useState<InventorySource>(v.source)
  // Coating drives the "not solid gold" warning (patches/0067).
  const [coating, setCoating] = useState<Coating>(v.coating)
  // Metal drives the Karat / Purity choices (karats for gold, 925 for
  // silver…); a new metal brings its own purity.
  const [metal, setMetal] = useState<string>(v.metal ?? '')
  const [karat, setKarat] = useState<string>(v.karat ?? '')
  // Grams and pennyweight fill each other (Eddy, 2026-12-10). A piece saved
  // with grams only opens with its dwt worked out.
  const [weightG, setWeightG] = useState(v.weight_grams ?? '')
  const [weightDwt, setWeightDwt] = useState(
    v.weight_dwt ?? linkedWeight(v.weight_grams ?? '', 'g', 'dwt'),
  )
  // Cost + list price are controlled so "Suggest price" can fill the list
  // and the item page can show the margin / below-melt lines as they change.
  const [costBasis, setCostBasis] = useState(v.cost_basis)
  const [listPrice, setListPrice] = useState(v.list_price ?? '')
  // Description card tabs (item page): the piece's details | its online text.
  const [descTab, setDescTab] = useState<'details' | 'online'>('details')
  const [onlineDesc, setOnlineDesc] = useState(v.online_description ?? '')
  const costNum = parseFloat(costBasis)
  const suggested =
    Number.isFinite(costNum) && costNum > 0 ? priceFromCost(costNum, targetMarginPct) : null

  function addTag() {
    const x = tagInput.trim()
    if (!x) return
    if (tags.includes(x)) {
      setTagInput('')
      return
    }
    setTags([...tags, x])
    setTagInput('')
  }
  function removeTag(tag: string) {
    setTags(tags.filter((tt) => tt !== tag))
  }

  // ── The fields, one element each; the two layouts place them. ──────────
  const customFieldsEl = (
    <CustomFieldsEditor
      initial={v.custom_fields}
      labels={customFieldLabels}
      error={fieldError?.('custom_fields')}
    />
  )
  const skuEl = (
    <Field
      label={t.inventory.sku}
      name="sku"
      defaultValue={v.sku ?? ''}
      placeholder={isEdit ? '' : t.inventory.skuAuto}
      help={isEdit ? undefined : t.inventory.skuHelp}
      error={fieldError?.('sku')}
      readOnly={isEdit}
    />
  )
  const categoryEl = (
    <Select
      label={t.inventory.category}
      name="category"
      defaultValue={v.category}
      error={fieldError?.('category')}
      // A firearm stays a firearm (it is on the gun log); nothing else
      // may become one here — guns enter by buy, forfeit or transfer in.
      options={
        v.category === 'firearm'
          ? [{ value: 'firearm', label: t.inventory.catFirearm }]
          : inventoryCategoryOptions(t.inventory)
      }
    />
  )
  const descriptionEl = (
    <Field
      label={t.inventory.description}
      name="description"
      required
      defaultValue={v.description}
      error={fieldError?.('description')}
      className={isDetail ? 'col-span-full' : 'md:col-span-2'}
    />
  )
  const brandEl = <Field label={t.inventory.brand} name="brand" defaultValue={v.brand ?? ''} />
  const modelEl = <Field label={t.inventory.model} name="model" defaultValue={v.model ?? ''} />
  const serialEl = (
    <Field
      label={t.inventory.serialNumber}
      name="serial_number"
      defaultValue={v.serial_number ?? ''}
    />
  )
  const legacyEl = (
    <Field
      label={t.inventory.legacyCode}
      name="legacy_code"
      defaultValue={v.legacy_code ?? ''}
      help={t.inventory.legacyCodeHelp}
    />
  )
  const conditionEl = (
    <Select
      label={t.inventory.condition}
      name="condition"
      defaultValue={v.condition ?? ''}
      error={fieldError?.('condition')}
      options={[
        { value: '', label: '—' },
        ...INVENTORY_CONDITIONS.map((c) => ({
          value: c,
          label: t.inventory.conditions[c],
        })),
      ]}
    />
  )
  const sizeEl = (
    <Field
      label={t.inventory.jewelrySize}
      name="jewelry_size"
      defaultValue={v.jewelry_size ?? ''}
      placeholder={t.inventory.jewelrySizePlaceholder}
      error={fieldError?.('jewelry_size')}
    />
  )

  const metalEls = (
    <>
      <Select
        label={t.inventory.metal}
        name="metal"
        value={metal}
        onChange={(next) => {
          setKarat((k) => purityAfterMetalChange(metal, next, k))
          setMetal(next)
        }}
        error={fieldError?.('metal')}
        options={inventoryMetalOptions(t.inventory)}
      />
      <PurityField
        metal={metal}
        name="karat"
        value={karat}
        onChange={setKarat}
        labelClassName={
          isDetail
            ? 'block text-xs font-semibold text-text-secondary'
            : 'block text-sm font-medium text-foreground'
        }
      />
      <Field
        label={t.inventory.weightGrams}
        name="weight_grams"
        type="number"
        step="0.0001"
        value={weightG}
        onChange={(next) => {
          setWeightG(next)
          setWeightDwt(linkedWeight(next, 'g', 'dwt'))
        }}
      />
      <Field
        label={t.inventory.weightDwt}
        name="weight_dwt"
        type="number"
        step="0.0001"
        value={weightDwt}
        onChange={(next) => {
          setWeightDwt(next)
          setWeightG(linkedWeight(next, 'dwt', 'g'))
        }}
      />
      <Select
        label={t.inventory.coating}
        name="coating"
        value={coating}
        onChange={(next) => setCoating(next as Coating)}
        error={fieldError?.('coating')}
        options={COATINGS.map((c) => ({ value: c, label: t.inventory.coatings[c] }))}
        className={isDetail ? undefined : 'md:col-span-2'}
      />
      <Field
        label={t.inventory.finish}
        name="finish"
        defaultValue={v.finish ?? ''}
        list="inventory-finish-suggestions"
        placeholder={t.inventory.finishPlaceholder}
        className={isDetail ? undefined : 'md:col-span-2'}
      />
      <datalist id="inventory-finish-suggestions">
        {FINISH_SUGGESTIONS.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      {!isSolidMetal(coating) ? (
        <p
          role="status"
          className={`${isDetail ? 'col-span-full' : 'md:col-span-4'} inline-flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-foreground`}
        >
          <Warning size={14} weight="bold" className="mt-0.5 shrink-0 text-warning" />
          <span>{t.inventory.coatingWarning}</span>
        </p>
      ) : null}
    </>
  )

  const listPriceEl = (
    <div className={`block space-y-1 ${isDetail ? 'col-span-2' : ''}`}>
      <Field
        label={t.inventory.listPrice}
        name="list_price"
        type="number"
        step="0.01"
        value={listPrice}
        onChange={setListPrice}
        big={isDetail}
      />
      <button
        type="button"
        onClick={() => suggested != null && setListPrice((Math.round(suggested * 100) / 100).toFixed(2))}
        disabled={suggested == null}
        title={t.inventory.suggestPriceHelp.replace(
          '{pct}',
          String(Math.round(targetMarginPct * 100)),
        )}
        className="inline-flex items-center gap-1 text-xs font-medium text-gold hover:underline disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Sparkle size={12} weight="bold" />
        {t.inventory.suggestPrice}
        {suggested != null ? (
          <span className="font-mono text-muted">({formatMoney(suggested)})</span>
        ) : null}
      </button>
    </div>
  )
  const wholesaleEl = (
    <Field
      label={t.inventory.wholesalePrice}
      name="wholesale_price"
      type="number"
      step="0.01"
      defaultValue={v.wholesale_price ?? ''}
    />
  )
  const salePriceEl = isEdit ? (
    <Field
      label={t.inventory.salePrice}
      name="sale_price"
      type="number"
      step="0.01"
      defaultValue={v.sale_price ?? ''}
    />
  ) : null

  const sourceEl = (
    <Select
      label={t.inventory.source}
      name="source"
      value={source}
      onChange={(next) => setSource(next as InventorySource)}
      error={fieldError?.('source')}
      options={[
        { value: 'bought', label: t.inventory.sourceBought },
        { value: 'pawn_forfeit', label: t.inventory.sourcePawnForfeit },
        { value: 'consigned', label: t.inventory.sourceConsigned },
        { value: 'new_stock', label: t.inventory.sourceNewStock },
        { value: 'repair_excess', label: t.inventory.sourceRepairExcess },
        { value: 'abandoned_repair', label: t.inventory.sourceAbandonedRepair },
      ]}
    />
  )
  const vendorEl = (
    <Field
      label={t.inventory.sourceVendor}
      name="source_vendor"
      defaultValue={v.source_vendor ?? ''}
    />
  )
  const acquiredAtEl = (
    <Field
      label={t.inventory.acquiredAt}
      name="acquired_at"
      type="date"
      required
      defaultValue={v.acquired_at}
    />
  )
  const holdUntilEl = (
    <Field
      label={t.inventory.holdUntil}
      name="hold_until"
      type="date"
      defaultValue={v.hold_until ?? ''}
      help={t.inventory.holdUntilHelp}
      className={isDetail ? undefined : 'md:col-span-2'}
    />
  )

  // Consignment — only for goods the shop does not own. The fields are
  // unmounted for any other source so a stale consignor cannot ride
  // along on a sourcing change; the schema clears them server-side too.
  const consignmentSection =
    consignmentEnabled && source === 'consigned' ? (
      <Section label={t.consignment.item.sectionLabel}>
        <div className={isDetail ? DETAIL_GRID : 'grid grid-cols-1 gap-3 md:grid-cols-2'}>
          <Select
            label={t.consignment.item.consignor}
            name="consignor_id"
            defaultValue={v.consignor_id ?? ''}
            help={t.consignment.item.consignorHelp}
            error={
              fieldError?.('consignor_id')
                ? t.consignment.errors.consignor_required
                : undefined
            }
            options={[
              { value: '', label: '—' },
              ...consignors.map((c) => ({ value: c.id, label: c.label })),
            ]}
          />
          <CommissionField
            name="consignment_commission_pct"
            label={t.consignment.item.commission}
            defaultFraction={
              v.consignment_commission_pct == null
                ? defaultCommissionPct
                : Number(v.consignment_commission_pct)
            }
            error={
              fieldError?.('consignment_commission_pct')
                ? t.consignment.errors.commission_required
                : undefined
            }
          />
          <Field
            label={t.consignment.item.minPrice}
            name="consignment_min_price"
            type="number"
            step="0.01"
            defaultValue={v.consignment_min_price ?? ''}
            help={t.consignment.item.minPriceHelp}
          />
          <Field
            label={t.consignment.item.expiresOn}
            name="consignment_expires_on"
            type="date"
            defaultValue={v.consignment_expires_on ?? ''}
            help={t.consignment.item.expiresOnHelp}
          />
        </div>
      </Section>
    ) : null

  const hasTrays = trays.length > 0
  const locationEl = hasTrays ? (
    <Select
      label={t.inventory.location}
      name="location"
      value={placeLoc}
      onChange={(l) => {
        // A tray belongs to one Location: changing it leaves that tray.
        if (shelfMode === 'tray' && !trays.some((tr) => tr.location === l && codeKey(tr.code) === codeKey(shelf))) {
          setShelf('')
          setShelfMode('none')
        }
        setPlaceLoc(l)
      }}
      error={fieldError?.('location')}
      options={inventoryLocationOptions(t.inventory)}
    />
  ) : (
    <Select
      label={t.inventory.location}
      name="location"
      defaultValue={v.location}
      error={fieldError?.('location')}
      options={inventoryLocationOptions(t.inventory)}
    />
  )
  const traysHere = trays.filter((tr) => tr.location === placeLoc)
  const shelfEl = hasTrays ? (
    <div className="space-y-2">
      <Select
        label={t.inventory.shelfLocation}
        name="shelf_tray"
        value={shelfMode === 'tray' ? `tray:${shelf}` : shelfMode === 'other' ? 'other' : ''}
        onChange={(val) => {
          if (val === 'other') {
            setShelfMode('other')
            if (shelfMode === 'tray') setShelf('')
          } else if (val.startsWith('tray:')) {
            setShelfMode('tray')
            setShelf(val.slice(5))
          } else {
            setShelfMode('none')
            setShelf('')
          }
        }}
        options={[
          { value: '', label: t.floorPlan.shelfNone },
          ...traysHere.map((tr) => ({
            value: `tray:${tr.code}`,
            label: `${tr.fixtureName ? `${tr.fixtureCode} · ${tr.fixtureName}` : tr.fixtureCode} — ${tr.code}${tr.holds ? ` (${tr.holds})` : ''}`,
          })),
          { value: 'other', label: t.floorPlan.shelfOther },
        ]}
      />
      {shelfMode === 'other' ? (
        <Field
          label={t.floorPlan.shelfOther}
          name="shelf_location"
          value={shelf}
          onChange={setShelf}
          placeholder={t.floorPlan.shelfOtherPlaceholder}
        />
      ) : (
        <input type="hidden" name="shelf_location" value={shelf} />
      )}
    </div>
  ) : (
    <Field
      label={t.inventory.shelfLocation}
      name="shelf_location"
      defaultValue={v.shelf_location ?? ''}
      placeholder={t.inventory.shelfLocationPlaceholder}
    />
  )
  const statusEl = (
    <Select
      label={t.inventory.status}
      name="status"
      defaultValue={v.status}
      error={fieldError?.('status')}
      options={[
        { value: 'available', label: t.inventory.statusAvailable },
        { value: 'held', label: t.inventory.statusHeld },
        { value: 'sold', label: t.inventory.statusSold },
        { value: 'scrapped', label: t.inventory.statusScrapped },
        { value: 'transferred', label: t.inventory.statusTransferred },
        { value: 'returned', label: t.inventory.statusReturned },
        // Only shown on an item a repair part took: the status is
        // the part's to change (add / remove the part), never here.
        ...(v.status === 'used_in_repair'
          ? [{ value: 'used_in_repair', label: t.inventory.statusUsedInRepair }]
          : []),
      ]}
    />
  )

  const tiktokEl = (
    <Field
      label={t.inventory.tiktokUrl}
      name="tiktok_url"
      defaultValue={v.tiktok_url ?? ''}
      placeholder={t.inventory.tiktokUrlPlaceholder}
      error={fieldError?.('tiktok_url') ? t.inventory.tiktokUrlInvalid : undefined}
      openLink={isDetail ? v.tiktok_url : null}
    />
  )
  const instagramEl = (
    <Field
      label={t.inventory.instagramUrl}
      name="instagram_url"
      defaultValue={v.instagram_url ?? ''}
      placeholder={t.inventory.instagramUrlPlaceholder}
      error={fieldError?.('instagram_url') ? t.inventory.instagramUrlInvalid : undefined}
      openLink={isDetail ? v.instagram_url : null}
    />
  )

  const notesEl = (
    <Textarea label={t.inventory.notes} name="notes" rows={3} defaultValue={v.notes ?? ''} />
  )
  const memoEl = (
    <Textarea
      label={t.inventory.staffMemo}
      name="staff_memo"
      rows={2}
      defaultValue={v.staff_memo ?? ''}
      help={t.inventory.staffMemoHelp}
    />
  )
  const hiddenEl = (
    <CheckRow
      name="is_hidden_from_catalog"
      defaultChecked={v.is_hidden_from_catalog}
      label={t.inventory.hideFromCatalog}
      help={t.inventory.hideFromCatalogHelp}
    />
  )
  const layawayEl = (
    <CheckRow
      name="layaway_allowed"
      defaultChecked={v.layaway_allowed}
      label={t.inventory.layawayAllowed}
      help={t.inventory.layawayAllowedHelp}
    />
  )
  const tagsEl = (
    <div className="mt-3">
      <span
        className={
          isDetail
            ? 'block text-xs font-semibold text-text-secondary'
            : 'block text-sm font-medium text-foreground'
        }
      >
        {t.inventory.tags}
      </span>
      <p className="mb-1 text-xs text-muted">{t.inventory.tagsHelp}</p>
      <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-md border border-border bg-card p-2">
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-xs text-foreground"
          >
            {tag}
            <button
              type="button"
              onClick={() => removeTag(tag)}
              className="text-muted hover:text-foreground"
              aria-label={`${t.common.remove} ${tag}`}
            >
              ×
            </button>
          </span>
        ))}
        <input
          type="text"
          aria-label={t.inventory.tags}
          value={tagInput}
          onChange={(e) => setTagInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addTag()
            } else if (e.key === 'Backspace' && !tagInput && tags.length > 0) {
              setTags(tags.slice(0, -1))
            }
          }}
          onBlur={addTag}
          className="min-w-[80px] flex-1 bg-transparent px-1 py-0.5 text-sm text-foreground outline-none"
        />
      </div>
      <input type="hidden" name="tags" value={tags.join(',')} />
    </div>
  )

  if (isDetail) {
    const d = t.inventory.detail
    const margin = marginAtList(listPrice, costBasis)
    const below = belowMeltBy(listPrice, detail.meltFullValue)
    // One Cost on this page (Eddy, 2026-12-10): it saves to cost_basis AND
    // acquired_cost. A piece that never had an acquired cost keeps none
    // while its cost stays 0.
    const acquiredCost =
      costBasis.trim() !== '' && (parseFloat(costBasis) > 0 || v.acquired_cost != null)
        ? costBasis
        : ''
    return (
      <LookContext.Provider value="detail">
        <div className="flex flex-wrap items-start gap-5">
          {/* Left column: takes the spare width; the rail wraps below it. */}
          <div className="min-w-0 flex-[999_1_560px] space-y-5">
            {detail.photos}
            <Section
              label={t.inventory.sectionDescription}
              tabs={
                <div role="tablist" className="flex gap-1 rounded-xl border border-border bg-background p-1">
                  {(['details', 'online'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="tab"
                      id={`desc-tab-${k}`}
                      aria-selected={descTab === k}
                      aria-controls={`desc-panel-${k}`}
                      onClick={() => setDescTab(k)}
                      className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${
                        descTab === k ? 'bg-card text-foreground shadow-sm' : 'text-muted hover:text-foreground'
                      }`}
                    >
                      {k === 'details' ? d.tabDetails : d.tabOnline}
                    </button>
                  ))}
                </div>
              }
            >
              {/* Both panels stay mounted: a hidden one still saves. A required
                  field left empty while the Online tab is open brings Details
                  back before the browser points at it. */}
              <div
                id="desc-panel-online"
                role="tabpanel"
                aria-labelledby="desc-tab-online"
                hidden={descTab !== 'online'}
              >
                <label className="block space-y-1">
                  <span className="flex items-baseline justify-between gap-2 text-xs font-semibold text-text-secondary">
                    {d.onlineDescription}
                    <span className="font-mono font-normal text-muted">{onlineDesc.length} / 5000</span>
                  </span>
                  <textarea
                    name="online_description"
                    rows={8}
                    maxLength={5000}
                    value={onlineDesc}
                    onChange={(e) => setOnlineDesc(e.target.value)}
                    placeholder={d.onlineDescriptionPlaceholder}
                    className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
                  />
                  <span className="block text-xs text-muted">{d.onlineDescriptionHelp}</span>
                  {fieldError?.('online_description') ? (
                    <span className="block text-xs text-danger">{d.onlineDescriptionTooLong}</span>
                  ) : null}
                </label>
              </div>
              <div
                id="desc-panel-details"
                role="tabpanel"
                aria-labelledby="desc-tab-details"
                hidden={descTab !== 'details'}
                onInvalidCapture={() => {
                  if (descTab !== 'details') flushSync(() => setDescTab('details'))
                }}
                className={DETAIL_GRID}
              >
                {descriptionEl}
                {categoryEl}
                {conditionEl}
                {sizeEl}
                {brandEl}
                {modelEl}
                {serialEl}
                {skuEl}
                {legacyEl}
              </div>
            </Section>
            <Section label={d.sectionMetalStones}>
              <div className={DETAIL_GRID}>{metalEls}</div>
              <div className="mt-5 border-t border-border pt-4">
                <h3 className="mb-2 text-xs font-semibold text-text-secondary">
                  {t.inventory.sectionStones}
                </h3>
                {detail.stones}
              </div>
            </Section>
            <Section label={t.inventory.sectionSourcing}>
              <div className={DETAIL_GRID}>
                {sourceEl}
                {vendorEl}
                {acquiredAtEl}
                {holdUntilEl}
              </div>
              {detail.spotAtAdd ? <div className="mt-4">{detail.spotAtAdd}</div> : null}
            </Section>
            <Section label={t.inventory.customFields.title} note={t.inventory.customFields.note}>
              {customFieldsEl}
            </Section>
            {consignmentSection}
            <Section label={t.inventory.sectionStaffOnly} note={d.staffOnlyNote}>
              {notesEl}
              {memoEl}
              {tagsEl}
            </Section>
          </div>

          {/* Right rail. */}
          <div className="min-w-0 flex-[1_1_340px] space-y-5">
            <Section label={t.inventory.sectionPricing}>
              <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
                {listPriceEl}
                {below != null ? (
                  <p
                    role="status"
                    className="col-span-2 flex items-start gap-2 rounded-md border border-warning bg-warning/10 px-3 py-2 text-sm text-foreground"
                  >
                    <Warning size={16} weight="bold" className="mt-0.5 shrink-0 text-warning" />
                    <span>{d.belowMelt.replace('{amount}', formatMoney(below / 100))}</span>
                  </p>
                ) : null}
                <Field
                  label={d.cost}
                  name="cost_basis"
                  type="number"
                  step="0.01"
                  required
                  value={costBasis}
                  onChange={setCostBasis}
                />
                <input type="hidden" name="acquired_cost" value={acquiredCost} />
                {salePriceEl}
                {wholesaleEl}
                {margin ? (
                  <p className="col-span-2 flex items-baseline justify-between gap-2 border-t border-border pt-3 text-sm">
                    <span className="text-text-secondary">{d.marginAtList}</span>
                    <span
                      className={`font-mono font-semibold ${margin.cents < 0 ? 'text-danger' : 'text-foreground'}`}
                    >
                      {formatMoney(margin.cents / 100)} · {margin.pct}%
                    </span>
                  </p>
                ) : null}
                {detail.meltBlock ? <div className="col-span-2">{detail.meltBlock}</div> : null}
              </div>
            </Section>
            {detail.railAfterPricing}
            <Section label={t.inventory.sectionLocationStatus}>
              <div className="grid gap-y-3.5">
                {statusEl}
                {locationEl}
                {shelfEl}
              </div>
            </Section>
            <Section label={d.sectionChannels}>
              <div className="space-y-1">
                {hiddenEl}
                {layawayEl}
              </div>
              <div className="mt-3 grid gap-y-3.5">
                {tiktokEl}
                {instagramEl}
              </div>
              <div className="mt-4 border-t border-border pt-3">{detail.ebayRow}</div>
            </Section>
          </div>
        </div>
      </LookContext.Provider>
    )
  }

  return (
    <div className="space-y-6">
      <Section label={t.inventory.sectionDescription}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {skuEl}
          {categoryEl}
          {descriptionEl}
          {brandEl}
          {modelEl}
          {serialEl}
          {legacyEl}
          {conditionEl}
          {sizeEl}
        </div>
      </Section>

      <Section label={t.inventory.sectionMetal}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">{metalEls}</div>
      </Section>

      <Section label={t.inventory.sectionPricing}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <Field
            label={t.inventory.costBasis}
            name="cost_basis"
            type="number"
            step="0.01"
            required
            value={costBasis}
            onChange={setCostBasis}
          />
          {wholesaleEl}
          {listPriceEl}
          {salePriceEl}
        </div>
      </Section>

      <Section label={t.inventory.sectionSourcing}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {sourceEl}
          {vendorEl}
          {acquiredAtEl}
          <Field
            label={t.inventory.acquiredCost}
            name="acquired_cost"
            type="number"
            step="0.01"
            defaultValue={v.acquired_cost ?? ''}
          />
          {holdUntilEl}
        </div>
      </Section>

      <Section label={t.inventory.customFields.title}>
        <p className="mb-2 text-xs text-muted">{t.inventory.customFields.note}</p>
        {customFieldsEl}
      </Section>

      {consignmentSection}

      <Section label={t.inventory.sectionLocationStatus}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {locationEl}
          {shelfEl}
          {statusEl}
        </div>
      </Section>

      <Section label={t.inventory.sectionSocial}>
        <p className="mb-2 text-xs text-muted">{t.inventory.socialHelp}</p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {tiktokEl}
          {instagramEl}
        </div>
      </Section>

      <Section label={t.inventory.sectionStaffOnly}>
        {notesEl}
        {memoEl}
        {hiddenEl}
        {layawayEl}
        {tagsEl}
      </Section>
    </div>
  )
}

function Section({
  label,
  note,
  tabs,
  children,
}: {
  label: string
  /** Small text at the right of the card's title (detail layout). */
  note?: string
  /** Tab buttons at the right of the card's title (detail layout). */
  tabs?: React.ReactNode
  children: React.ReactNode
}) {
  const look = useContext(LookContext)
  if (look === 'detail') {
    return (
      <section className="rounded-xl border border-border bg-card px-6 pb-6 pt-5">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-bold text-foreground">{label}</h2>
          {note ? <span className="text-xs text-muted">{note}</span> : null}
          {tabs}
        </div>
        {children}
      </section>
    )
  }
  return (
    <fieldset className="rounded-xl border border-border bg-card p-4">
      <legend className="px-1 text-sm font-semibold text-foreground">{label}</legend>
      <div className="mt-2">{children}</div>
    </fieldset>
  )
}

function labelClass(look: Look): string {
  return look === 'detail'
    ? 'text-xs font-semibold text-text-secondary'
    : 'text-sm font-medium text-foreground'
}

function CheckRow({
  name,
  defaultChecked,
  label,
  help,
}: {
  name: string
  defaultChecked: boolean
  label: string
  help: string
}) {
  return (
    <label className="mt-3 flex min-h-11 items-start gap-3 text-sm">
      <input
        type="checkbox"
        name={name}
        value="on"
        defaultChecked={defaultChecked}
        className="mt-0.5 h-4 w-4 rounded border-border text-gold focus:ring-gold"
      />
      <span className="flex flex-col gap-0.5">
        <span className="font-medium text-foreground">{label}</span>
        <span className="text-xs text-muted">{help}</span>
      </span>
    </label>
  )
}

function Field({
  label,
  name,
  required,
  type = 'text',
  defaultValue,
  value,
  onChange,
  placeholder,
  help,
  step,
  error,
  readOnly,
  className,
  list,
  big = false,
  openLink = null,
}: {
  label: string
  name: string
  required?: boolean
  type?: string
  defaultValue?: string
  /** Pass with onChange to control the input from parent state. */
  value?: string
  onChange?: (value: string) => void
  placeholder?: string
  help?: string
  step?: string
  error?: string
  readOnly?: boolean
  className?: string
  /** id of a <datalist> for suggestions. */
  list?: string
  /** The large List price input of the item page. */
  big?: boolean
  /** A saved link to open next to the label. */
  openLink?: string | null
}) {
  const look = useContext(LookContext)
  const { t } = useI18n()
  const controlled = value !== undefined && onChange !== undefined
  return (
    <label className={`block space-y-1 ${className ?? ''}`}>
      <span className={`flex items-center justify-between gap-2 ${labelClass(look)}`}>
        {label}
        {openLink ? (
          <a
            href={openLink}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-semibold text-blue hover:underline"
          >
            {t.inventory.detail.openLink} ↗
          </a>
        ) : null}
      </span>
      <input
        type={type}
        name={name}
        required={required}
        {...(controlled
          ? { value, onChange: (e) => onChange(e.target.value) }
          : { defaultValue })}
        placeholder={placeholder}
        step={step}
        // Every number on this form is a price or a weight — never negative
        // (Zod + DB CHECKs reject it; this stops the wheel/arrow from going there).
        min={type === 'number' ? '0' : undefined}
        readOnly={readOnly}
        list={list}
        className={`block w-full rounded-md border bg-card px-3 text-foreground focus:outline-none focus:ring-2 focus:ring-blue/10 ${
          big ? 'h-14 font-mono text-[26px] font-bold' : 'min-h-11 py-2'
        } ${
          error
            ? 'border-danger focus:border-danger'
            : 'border-border focus:border-blue'
        } ${readOnly ? 'bg-background text-muted' : ''}`}
      />
      {help ? <span className="block text-xs text-muted">{help}</span> : null}
      {error ? <span className="block text-xs text-danger">{error}</span> : null}
    </label>
  )
}

function Select({
  label,
  name,
  defaultValue,
  value,
  onChange,
  options,
  error,
  help,
  className,
}: {
  label: string
  name: string
  defaultValue?: string
  /** Pass with onChange to drive the select from parent state instead. */
  value?: string
  onChange?: (value: string) => void
  options: ReadonlyArray<{ value: string; label: string }>
  error?: string
  help?: string
  className?: string
}) {
  const look = useContext(LookContext)
  const controlled = value !== undefined && onChange !== undefined
  return (
    <label className={`block space-y-1 ${className ?? ''}`}>
      <span className={`block ${labelClass(look)}`}>{label}</span>
      <select
        name={name}
        {...(controlled
          ? { value, onChange: (e) => onChange(e.target.value) }
          : { defaultValue })}
        className={`block min-h-11 w-full rounded-md border bg-card px-3 py-2 text-foreground focus:outline-none focus:ring-2 focus:ring-blue/10 ${
          error
            ? 'border-danger focus:border-danger'
            : 'border-border focus:border-blue'
        }`}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {help ? <span className="block text-xs text-muted">{help}</span> : null}
      {error ? <span className="block text-xs text-danger">{error}</span> : null}
    </label>
  )
}

function Textarea({
  label,
  name,
  rows = 3,
  defaultValue,
  help,
}: {
  label: string
  name: string
  rows?: number
  defaultValue?: string
  help?: string
}) {
  const look = useContext(LookContext)
  return (
    <label className="mb-3 block space-y-1 last:mb-0">
      <span className={`block ${labelClass(look)}`}>{label}</span>
      <textarea
        name={name}
        rows={rows}
        defaultValue={defaultValue}
        className="block w-full rounded-xl border-2 border-border bg-background px-4 py-3 text-sm text-foreground outline-none transition-colors focus:border-blue"
      />
      {help ? <span className="block text-xs text-muted">{help}</span> : null}
    </label>
  )
}
