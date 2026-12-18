'use client'

import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { DeleteWithReason } from '@/components/deletes/DeleteWithReason'
import { INVENTORY_DELETE_REASONS } from '@/lib/deletes/rules'
import { trayOfPiece, type TrayOption } from '@/lib/floor-plan/model'
import { deleteErrorText } from '@/lib/deletes/messages'
import {
  ArrowLeft,
  MapTrifold,
  DotsThree,
  HandCoins,
  Image as ImageIcon,
  Plus,
  Star,
  Storefront,
  Trash,
  Upload,
  UploadSimple,
  X,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { fitPhotoForUpload } from '@/lib/uploads/fit-photo'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { r2 } from '@/lib/money'
import { splitConsignment, toMoney } from '@/lib/consignment/math'
import {
  InventoryFormFields,
  type ConsignorOption,
  type InventoryFieldValues,
} from '@/components/inventory/InventoryFormFields'
import {
  inventoryCategoryOptions,
  inventoryLocationOptions,
  inventoryStatusLabel,
} from '@/components/inventory/options'
import {
  addInventoryStoneAction,
  deleteInventoryItemAction,
  deleteInventoryPhotoAction,
  deleteInventoryStoneAction,
  makePhotoPrimaryAction,
  reorderInventoryPhotosAction,
  replaceInventoryPhotoAction,
  updateInventoryItemAction,
  updateInventoryStoneAction,
  uploadInventoryPhotoAction,
  type UpdateInventoryItemState,
} from './actions'
import { customFieldsFromDb, customFieldsFromEcho } from '@/lib/inventory/custom-fields'
import { meltMetalFromItem } from '@/lib/spot-prices/purity'
import { PhotoViewer } from '@/components/uploads/PhotoViewer'
import { FOCUS } from '@/lib/ui/ledger'
import { PHOTO_ACCEPT } from '@/lib/uploads/mime'
import {
  createEbayDraftAction,
  endEbayListingAction,
  publishEbayListingAction,
  syncEbayListingAction,
  updateEbayDraftAction,
} from './ebay-actions'
import PrintTagsMenu from '@/components/labels/PrintTagsMenu'
import type { TemplateChoice } from '@/lib/labels/templates'
import InventoryEbayPanel, {
  type EbayPanelListing,
} from '@/components/ebay/InventoryEbayPanel'
import { EbayStatusPill } from '@/components/ebay/StatusPill'
import type {
  InventoryCategory,
  InventoryLocation,
  InventorySource,
  InventoryStatus,
  MetalPurity,
  MetalType,
} from '@/types/database-aliases'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

/** Drop target id of the large photo: dropped there = the main photo. */
const MAIN_DROP = '__main__'

/** The edit form's id: the pinned header's Save button submits it from outside. */
const FORM_ID = 'inventory-item-form'

export type InventoryPhotoItem = {
  id: string
  mime_type: string | null
  position: number
  is_primary: boolean
  caption: string | null
  created_at: string
  signed_url: string | null
}

export type InventoryMeltSummary = {
  /** What the shop pays (USD, 4dp): full melt × the tenant pay rate. */
  value: number
  /** Full melt (USD, 4dp): spot × weight at 100%, no pay rate. */
  full_value: number
  /** Effective per-gram price after multiplier. */
  effective_per_gram: number
  /** Raw spot per-gram before multiplier. */
  spot_per_gram: number
  /** Tenant pay-rate override applied (1.0 when none configured). */
  multiplier: number
  /** Spot-row source label ('gold-api' / 'yahoo-futures' / 'stooq' / 'manual' / 'seed' — older rows may still read 'yahoo-finance' or 'metals.live'). */
  source: string
  /** Spot-row fetched_at ISO timestamp. */
  fetched_at: string
  /** Resolved purity bucket used for the lookup. */
  purity: MetalPurity
  /** Today's spot of the PURE metal (gold 24K…), per troy oz and per gram; null = not read. */
  pure: { purity: MetalPurity; per_oz: number; per_gram: number; fetched_at: string } | null
}

export type InventoryStoneItem = {
  id: string
  count: number
  stone_type: string | null
  cut: string | null
  carat: number | null
  is_total_carat: boolean
  color: string | null
  clarity: string | null
  /** The grading report number (patches/0285). */
  certificate: string | null
  certificate_lab: string | null
  certificate_details: string | null
  position: number
  notes: string | null
}

type ItemRecord = {
  id: string
  tenant_id: string
  sku: string
  sku_number: number
  description: string
  category: InventoryCategory
  brand: string | null
  model: string | null
  serial_number: string | null
  metal: MetalType | null
  karat: string | null
  weight_grams: number | string | null
  weight_dwt: number | string | null
  condition: InventoryFieldValues['condition']
  coating: InventoryFieldValues['coating'] | null
  finish: string | null
  jewelry_size: string | null
  shelf_location: string | null
  legacy_code: string | null
  wholesale_price: number | string | null
  cost_basis: number | string
  list_price: number | string | null
  sale_price: number | string | null
  sold_at: string | null
  source: InventorySource
  source_vendor: string | null
  acquired_at: string
  acquired_cost: number | string | null
  hold_until: string | null
  location: InventoryLocation
  status: InventoryStatus
  notes: string | null
  staff_memo: string | null
  online_description: string | null
  tags: string[] | null
  tiktok_url: string | null
  instagram_url: string | null
  is_hidden_from_catalog: boolean | null
  layaway_allowed: boolean
  consignor_id: string | null
  consignment_commission_pct: number | string | null
  consignment_min_price: number | string | null
  consignment_expires_on: string | null
  import_source: string | null
  /** patches/0285 — written by the database only. */
  spot_at_add_metal: string | null
  spot_at_add_oz: number | string | null
  spot_at_add_fetched_at: string | null
  custom_fields: unknown
  created_at: string
  updated_at: string
}

/** Display names for inventory_items.import_source (brand names, not translated). */
const IMPORT_SOURCE_NAMES: Record<string, string> = { lightspeed: 'Lightspeed', shopify: 'Shopify', woocommerce: 'WooCommerce' }

function asFieldStr(v: number | string | null | undefined): string | null {
  if (v == null) return null
  return typeof v === 'string' ? v : String(v)
}

/**
 * What the consignor would take home if this item sold at its current
 * price. Uses the same splitConsignment() the accrual trigger mirrors, so
 * the preview and the eventual payable agree.
 */
function consignedPayoutPreview(item: ItemRecord): string {
  const price = toMoney(item.sale_price ?? item.list_price)
  const { payable } = splitConsignment({
    gross: price,
    commissionPct: toMoney(item.consignment_commission_pct),
  })
  return formatMoney(payable)
}

/**
 * Map a flat string-only echo from the server-action error response back
 * into InventoryFieldValues so uncontrolled inputs can be repopulated
 * after React 19's auto-form-reset.
 */
function echoToInventoryFieldValues(
  echo: Record<string, string>,
  fallback: InventoryFieldValues,
): InventoryFieldValues {
  const s = (k: string): string | null => {
    const v = echo[k]
    return v == null || v === '' ? null : v
  }
  return {
    ...fallback,
    sku: s('sku') ?? fallback.sku,
    description: echo.description ?? fallback.description,
    category: ((echo.category || fallback.category) as InventoryCategory),
    brand: s('brand'),
    model: s('model'),
    serial_number: s('serial_number'),
    metal: (s('metal') as MetalType | null) ?? null,
    karat: s('karat'),
    weight_grams: s('weight_grams'),
    weight_dwt: s('weight_dwt'),
    condition: (s('condition') as InventoryFieldValues['condition']) ?? null,
    coating: (s('coating') as InventoryFieldValues['coating']) ?? 'none',
    finish: s('finish'),
    jewelry_size: s('jewelry_size'),
    shelf_location: s('shelf_location'),
    legacy_code: s('legacy_code'),
    wholesale_price: s('wholesale_price'),
    cost_basis: echo.cost_basis ?? fallback.cost_basis,
    list_price: s('list_price'),
    sale_price: s('sale_price'),
    source: ((echo.source || fallback.source) as InventorySource),
    source_vendor: s('source_vendor'),
    acquired_at:
      echo.acquired_at && echo.acquired_at.trim() !== ''
        ? echo.acquired_at
        : fallback.acquired_at,
    acquired_cost: s('acquired_cost'),
    hold_until: s('hold_until'),
    location: ((echo.location || fallback.location) as InventoryLocation),
    status: ((echo.status || fallback.status) as InventoryStatus),
    notes: s('notes'),
    staff_memo: s('staff_memo'),
    online_description: s('online_description'),
    tags:
      typeof echo.tags === 'string' && echo.tags.trim() !== ''
        ? echo.tags.split(',').map((t) => t.trim()).filter(Boolean)
        : [],
    tiktok_url: s('tiktok_url'),
    instagram_url: s('instagram_url'),
    is_hidden_from_catalog: echo.is_hidden_from_catalog === 'on',
    layaway_allowed: echo.layaway_allowed === 'on',
    consignor_id: s('consignor_id'),
    consignment_commission_pct: s('consignment_commission_pct'),
    consignment_min_price: s('consignment_min_price'),
    consignment_expires_on: s('consignment_expires_on'),
    custom_fields: customFieldsFromEcho(echo.custom_fields) ?? fallback.custom_fields,
  }
}

/** Status pill tone: a dot in the status color, the words in ink (contrast). */
const STATUS_TONE: Partial<Record<InventoryStatus, { pill: string; dot: string }>> = {
  available: { pill: 'bg-success/15 border-success/30', dot: 'bg-success' },
  held: { pill: 'bg-warning/15 border-warning/30', dot: 'bg-warning' },
  sold: { pill: 'bg-info/10 border-info/30', dot: 'bg-info' },
  used_in_repair: { pill: 'bg-info/10 border-info/30', dot: 'bg-info' },
}

export default function InventoryDetail({
  item,
  photos,
  stones,
  melt,
  ebayConnected,
  ebayListing,
  consignmentEnabled = false,
  consignors = [],
  defaultCommissionPct = 0.2,
  targetMarginPct = 0.5,
  imported = null,
  tagChoices,
  justSaved = false,
  usedOnRepair = null,
  firearm = null,
  memo = null,
  rfid = null,
  channels = null,
  canDelete = false,
  storeUrl = null,
  customFieldLabels = [],
  trays = [],
}: {
  /** Custom-field labels the store already used (suggestions). */
  customFieldLabels?: string[]
  /** The store's floor plan trays (patches/0304); empty = no drawing. */
  trays?: TrayOption[]
  /** The piece's online store page; null when the store does not show it. */
  storeUrl?: string | null
  /** 'inventory.delete' (patches/0159, 0191). */
  canDelete?: boolean
  /** A firearm: its gun-log line + the buyer's 4473 before sale (FirearmSaleCard, patches/0153). */
  firearm?: React.ReactNode
  /** The piece on memo from a vendor (ItemMemoCard, patches/0325); null = not shown. */
  memo?: React.ReactNode
  /** The piece's RFID tag (RfidTagControl, patches/0261); null = nothing to show. */
  rfid?: React.ReactNode
  /** The piece on Shopify / WooCommerce (ItemChannelListings, patches/0275); null = no channel. */
  channels?: React.ReactNode
  /** The repair ticket this item went into as a part (status used_in_repair). */
  usedOnRepair?: { id: string; ticket_number: string } | null
  /** Set when the piece came from an import (source + shop-day date). */
  imported?: { source: string; date: string } | null
  item: ItemRecord
  photos: InventoryPhotoItem[]
  stones: InventoryStoneItem[]
  melt: InventoryMeltSummary | null
  ebayConnected: boolean
  ebayListing: EbayPanelListing | null
  consignmentEnabled?: boolean
  consignors?: ConsignorOption[]
  defaultCommissionPct?: number
  targetMarginPct?: number
  tagChoices: TemplateChoice[]
  justSaved?: boolean
}) {
  const { t } = useI18n()
  const [showSavedPrompt, setShowSavedPrompt] = useState(justSaved)

  const [state, formAction, pending] = useActionState<
    UpdateInventoryItemState,
    FormData
  >(updateInventoryItemAction, {})

  const fieldError = (key: string) => state.fieldErrors?.[key]

  const recordInitial: InventoryFieldValues = {
    sku: item.sku,
    description: item.description,
    category: item.category,
    brand: item.brand,
    model: item.model,
    serial_number: item.serial_number,
    metal: item.metal,
    karat: item.karat,
    weight_grams: asFieldStr(item.weight_grams),
    weight_dwt: asFieldStr(item.weight_dwt),
    condition: item.condition ?? null,
    coating: item.coating ?? 'none',
    finish: item.finish,
    jewelry_size: item.jewelry_size,
    shelf_location: item.shelf_location,
    legacy_code: item.legacy_code,
    wholesale_price: asFieldStr(item.wholesale_price),
    cost_basis: asFieldStr(item.cost_basis) ?? '0',
    list_price: asFieldStr(item.list_price),
    sale_price: asFieldStr(item.sale_price),
    source: item.source,
    source_vendor: item.source_vendor,
    acquired_at: item.acquired_at,
    acquired_cost: asFieldStr(item.acquired_cost),
    hold_until: item.hold_until,
    location: item.location,
    status: item.status,
    notes: item.notes,
    staff_memo: item.staff_memo,
    online_description: item.online_description,
    tags: item.tags ?? [],
    tiktok_url: item.tiktok_url,
    instagram_url: item.instagram_url,
    is_hidden_from_catalog: item.is_hidden_from_catalog ?? false,
    layaway_allowed: item.layaway_allowed,
    consignor_id: item.consignor_id,
    consignment_commission_pct: asFieldStr(item.consignment_commission_pct),
    consignment_min_price: asFieldStr(item.consignment_min_price),
    consignment_expires_on: item.consignment_expires_on,
    custom_fields: customFieldsFromDb(item.custom_fields),
  }

  // Form-reset workaround: React 19 auto-resets <form action={fn}> after
  // submission. On validation error we bump a key + repopulate from the
  // echoed FormData so the user's typed values aren't wiped. Uses the
  // official "compute state during render based on prev state" pattern
  // (avoids react-hooks/set-state-in-effect + react-hooks/refs).
  const initial: InventoryFieldValues = state.values
    ? echoToInventoryFieldValues(state.values, recordInitial)
    : recordInitial
  const [lastState, setLastState] = useState(state)
  const [formGen, setFormGen] = useState(0)
  if (state !== lastState) {
    setLastState(state)
    if (state.values) setFormGen((g) => g + 1)
  }

  // Header summary: the SAVED values, read-only.
  const categoryLabel =
    item.category === 'firearm'
      ? t.inventory.catFirearm
      : (inventoryCategoryOptions(t.inventory).find((o) => o.value === item.category)?.label ??
        item.category)
  const locationLabel =
    inventoryLocationOptions(t.inventory).find((o) => o.value === item.location)?.label ??
    item.location
  // The tray this piece belongs in on the floor plan (patches/0304).
  const tray = trayOfPiece(trays, item.location, item.shelf_location)
  const grams = item.weight_grams == null ? null : Number(item.weight_grams)
  const summary = [
    locationLabel,
    categoryLabel,
    grams != null && grams > 0 ? `${grams} g` : null,
  ].filter(Boolean)
  const tone = STATUS_TONE[item.status] ?? { pill: 'bg-background border-border', dot: 'bg-muted' }

  return (
    <div className="mx-auto max-w-[1360px] space-y-5">
      <Link
        href="/inventory"
        className="inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground"
      >
        <ArrowLeft size={14} weight="bold" />
        {t.inventory.backToList}
      </Link>

      <PinnedHeader
        title={item.description}
        chips={
          <>
            <span className="font-mono text-sm text-muted">{item.sku}</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold text-foreground ${tone.pill}`}
            >
              <span aria-hidden className={`h-2 w-2 rounded-full ${tone.dot}`} />
              {inventoryStatusLabel(t.inventory, item.status)}
            </span>
            {storeUrl ? (
              <a
                href={storeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-xs font-semibold text-blue hover:underline"
              >
                <Storefront size={14} weight="bold" />
                {t.inventory.onlineStoreLink}
              </a>
            ) : null}
            {/* Consigned goods are not the shop's property, and the register
                refuses a line under the agreed floor. Say both here, where a
                clerk looks before quoting a price. */}
            {item.consignor_id ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/30 bg-gold/10 px-2.5 py-0.5 text-xs text-foreground">
                <HandCoins size={14} weight="bold" className="text-gold" />
                {t.consignment.item.badge}
                {item.consignment_commission_pct != null ? (
                  <span className="font-mono text-muted">
                    {t.consignment.item.badgeOwed.replace(
                      '{amount}',
                      consignedPayoutPreview(item),
                    )}
                  </span>
                ) : null}
              </span>
            ) : null}
            {imported ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-info/30 bg-info/5 px-2.5 py-0.5 text-xs text-foreground">
                <UploadSimple size={14} weight="bold" className="text-info" />
                {t.inventory.importedBadge
                  .replace('{source}', IMPORT_SOURCE_NAMES[imported.source] ?? imported.source)
                  .replace('{date}', imported.date)}
              </span>
            ) : null}
            {summary.length > 0 ? (
              <span className="text-sm text-muted">{summary.join(' · ')}</span>
            ) : null}
            {tray ? (
              <Link
                href={`/inventory/floor-plan?tray=${encodeURIComponent(tray.code)}`}
                title={t.floorPlan.seeOnPlan}
                className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/10 px-2.5 py-0.5 text-xs font-semibold text-foreground hover:bg-gold/20"
              >
                <MapTrifold size={14} weight="bold" className="text-gold" />
                {t.floorPlan.onPlanLink
                  .replace('{fixture}', tray.fixtureName ? `${tray.fixtureCode} · ${tray.fixtureName}` : tray.fixtureCode)
                  .replace('{tray}', tray.code)}
              </Link>
            ) : null}
          </>
        }
        actions={
          <>
            <PrintTagsMenu
              kind="inventory"
              target={{ ids: item.id }}
              choices={tagChoices}
              label={t.tags.print}
            />
            {canDelete ? (
              <MoreMenu>
                <DeleteItemButton itemId={item.id} status={item.status} />
              </MoreMenu>
            ) : null}
            <button
              type="submit"
              form={FORM_ID}
              disabled={pending}
              className="inline-flex h-11 items-center rounded-xl bg-gold px-5 font-bold text-navy transition-all hover:-translate-y-0.5 hover:bg-gold-2 hover:shadow-lg disabled:opacity-50"
            >
              {pending ? t.common.saving : t.inventory.submitUpdate}
            </button>
          </>
        }
      />

      {showSavedPrompt ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success/5 px-4 py-3">
          <span className="text-sm text-foreground">{t.tags.savedPrompt}</span>
          <div className="flex items-center gap-2">
            <PrintTagsMenu
              kind="inventory"
              target={{ ids: item.id }}
              choices={tagChoices}
              label={t.tags.print}
              onPrinted={() => setShowSavedPrompt(false)}
            />
            <button
              type="button"
              onClick={() => setShowSavedPrompt(false)}
              className="rounded-md px-3 py-2 text-sm text-muted hover:text-foreground"
            >
              {t.tags.notNow}
            </button>
          </div>
        </div>
      ) : null}

      {item.status === 'used_in_repair' ? (
        <p className="rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground">
          {t.inventory.usedInRepairNote}{' '}
          {usedOnRepair ? (
            <Link
              href={`/repair/${usedOnRepair.id}`}
              className="font-mono font-bold text-blue hover:underline"
            >
              {usedOnRepair.ticket_number}
            </Link>
          ) : null}
        </p>
      ) : null}

      {state.error ? (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {state.error === 'item_used_in_repair'
            ? t.inventory.usedInRepairLocked
            : state.error.startsWith('memo:')
              ? ((t.memo.errors as Record<string, string>)[state.error.slice(5)] ?? t.memo.errors.failed)
              : state.error}
        </div>
      ) : state.fieldErrors && Object.keys(state.fieldErrors).length > 0 ? (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {t.common.fixErrorsBelow}
        </div>
      ) : null}
      {state.ok ? (
        <div className="rounded-md border border-success/30 bg-success/5 px-3 py-2 text-sm text-success">
          {t.common.save} ✓
        </div>
      ) : null}

      {/* Has forms of its own: outside the edit form. */}
      {firearm}
      {memo}

      {/* Everything inside is the edit form — the photo, stone and eBay
          pieces in it hold no <form> and no named input of their own. */}
      <form id={FORM_ID} action={formAction}>
        <input type="hidden" name="id" value={item.id} />
        <input type="hidden" name="__current_sold_at" value={item.sold_at ?? ''} />
        <InventoryFormFields
          key={formGen}
          initial={initial}
          fieldError={fieldError}
          isEdit
          consignmentEnabled={consignmentEnabled}
          consignors={consignors}
          defaultCommissionPct={defaultCommissionPct}
          targetMarginPct={targetMarginPct}
          layout="detail"
          customFieldLabels={customFieldLabels}
          trays={trays}
          detail={{
            photos: <PhotosPanel itemId={item.id} photos={photos} />,
            stones: <StonesPanel itemId={item.id} stones={stones} />,
            meltFullValue: melt?.full_value ?? null,
            meltBlock: melt ? <MeltBlock melt={melt} /> : null,
            ebayRow: <EbayRow connected={ebayConnected} listing={ebayListing} />,
            spotAtAdd: <SpotAtAdd item={item} />,
            // Right side, under Pricing (Eddy, 2026-12-17). Neither holds a
            // <form> or a named input; the tag reader box stops Enter.
            railAfterPricing:
              rfid || channels ? (
                <>
                  {rfid ? <div className="rounded-xl border border-border bg-card p-4">{rfid}</div> : null}
                  {channels}
                </>
              ) : null,
          }}
        />
      </form>

      {/* The eBay listing editor (has its own buttons and inputs): below the
          form, reached from the Selling channels row. */}
      {ebayConnected ? (
        <div id="ebay" className="scroll-mt-24">
          <InventoryEbayPanel
            inventoryItemId={item.id}
            ebayConnected={ebayConnected}
            listing={ebayListing}
            photoChoices={photos
              .filter((p): p is InventoryPhotoItem & { signed_url: string } =>
                !!p.signed_url,
              )
              .map((p) => ({
                id: p.id,
                url: p.signed_url,
                is_primary: p.is_primary,
              }))}
            defaultDraft={{
              title: item.description.slice(0, 80),
              condition_id: '3000', // 'Used' — operator overrides per item
              category_id: '',
              format: 'FIXED_PRICE',
              list_price:
                item.list_price != null ? String(item.list_price) : '0',
              currency: 'USD',
              quantity: '1',
              description: item.description,
              marketing_message: null,
              photo_urls: photos
                .filter((p) => !!p.signed_url)
                .map((p) => p.signed_url as string),
            }}
            createDraftAction={createEbayDraftAction}
            updateListingAction={updateEbayDraftAction}
            publishListingAction={publishEbayListingAction}
            endListingAction={endEbayListingAction}
            syncListingAction={syncEbayListingAction}
          />
        </div>
      ) : null}
    </div>
  )
}

/**
 * The title row stays at the top of the window while the page scrolls.
 * CSS `sticky` cannot do it here: the staff layout's <main> scrolls sideways
 * (overflow-x: auto), which makes it the sticky box. So once the header's
 * slot leaves the top, the header turns `fixed` over the slot's own left
 * and width, and the slot keeps its height so nothing jumps.
 */
function PinnedHeader({
  title,
  chips,
  actions,
}: {
  title: string
  chips: React.ReactNode
  actions: React.ReactNode
}) {
  const slotRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const [pin, setPin] = useState<{ left: number; width: number; height: number } | null>(null)

  useEffect(() => {
    const slot = slotRef.current
    if (!slot) return
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const r = slot.getBoundingClientRect()
        if (r.top < 0) {
          setPin((p) => ({
            left: r.left,
            width: r.width,
            // Keep the height the header had in place (unpinned it is the slot).
            height: p?.height ?? headerRef.current?.offsetHeight ?? r.height,
          }))
        } else {
          setPin(null)
        }
      })
    }
    update()
    window.addEventListener('scroll', update, { passive: true, capture: true })
    window.addEventListener('resize', update)
    const ro = new ResizeObserver(update)
    ro.observe(slot)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', update, { capture: true })
      window.removeEventListener('resize', update)
      ro.disconnect()
    }
  }, [])

  return (
    <div ref={slotRef} style={pin ? { height: pin.height } : undefined}>
      <div
        ref={headerRef}
        style={pin ? { left: pin.left, width: pin.width } : undefined}
        className={
          pin
            ? 'fixed top-0 z-30 rounded-b-xl border border-t-0 border-border bg-card/95 px-4 py-2 shadow-lg backdrop-blur'
            : ''
        }
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1
              className={`font-display font-bold text-foreground ${
                pin ? 'truncate text-xl' : 'text-3xl'
              }`}
            >
              {title}
            </h1>
            {pin ? null : (
              <div className="mt-2 flex flex-wrap items-center gap-2">{chips}</div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </div>
      </div>
    </div>
  )
}

/** "More" — today only Delete. Stays open while its delete dialog is open. */
function MoreMenu({ children }: { children: React.ReactNode }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      // The delete <dialog> is inside `ref`, so a click in it keeps the menu.
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !ref.current?.querySelector('dialog[open]')) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex h-11 items-center gap-1 rounded-xl border border-border bg-card px-3 text-sm font-semibold text-foreground hover:bg-background ${FOCUS}`}
      >
        <DotsThree size={18} weight="bold" />
        {t.inventory.detail.more}
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-full z-40 mt-1 min-w-48 rounded-xl border border-border bg-card p-2 shadow-lg"
        >
          {children}
        </div>
      ) : null}
    </div>
  )
}

function EbayRow({
  connected,
  listing,
}: {
  connected: boolean
  listing: EbayPanelListing | null
}) {
  const { t } = useI18n()
  const d = t.inventory.detail
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 text-sm">
      <span className="font-semibold text-foreground">{d.ebay}</span>
      {!connected ? (
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-muted">{t.ebay.notConnected}</span>
          <a
            href="/settings/integrations/ebay"
            className="font-semibold text-blue hover:underline"
          >
            {t.ebay.connectCta} →
          </a>
        </span>
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          {listing ? (
            <EbayStatusPill status={listing.status} />
          ) : (
            <span className="text-muted">{d.ebayNoListing}</span>
          )}
          <a href="#ebay" className="font-semibold text-blue hover:underline">
            {d.ebayManage} ↓
          </a>
        </span>
      )}
    </div>
  )
}

/**
 * One large photo (4:3) and a 3-column grid of every photo beside it, the
 * last cell "+ Add". A thumbnail shows that photo large; the large one opens
 * the viewer. Drag thumbnails to change the order — the first is the main
 * photo (reorderInventoryPhotosAction). Lives inside the edit form: buttons
 * only, and the file input has no name.
 */
function PhotosPanel({
  itemId,
  photos,
}: {
  itemId: string
  photos: InventoryPhotoItem[]
}) {
  const { t } = useI18n()
  const d = t.inventory.detail
  const ref = useRef<HTMLInputElement>(null)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  // The order shown while a drag is being saved; null = the saved order.
  const [order, setOrder] = useState<string[] | null>(null)
  // Drag with pointer events, not HTML5 drag-and-drop: the same code works
  // with a mouse and a finger (HTML5 DnD does nothing on a touch screen).
  const [drag, setDrag] = useState<{ id: string; overId: string | null } | null>(null)
  const pointer = useRef<{ id: string; x: number; y: number; active: boolean; over: string | null } | null>(null)
  const suppressClick = useRef(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const byId = new Map(photos.map((p) => [p.id, p]))
  const list =
    order && order.length === photos.length && order.every((id) => byId.has(id))
      ? order.map((id) => byId.get(id) as InventoryPhotoItem)
      : photos
  const selected = list.find((p) => p.id === selectedId) ?? list[0] ?? null

  function onPick() {
    setError(null)
    ref.current?.click()
  }

  function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0]
    if (!picked) return
    startTransition(async () => {
      // HEIC becomes JPEG and a big photo shrinks (lib/uploads/fit-photo).
      const fd = new FormData()
      fd.set('item_id', itemId)
      fd.set('file', await fitPhotoForUpload(picked))
      const res = await uploadInventoryPhotoAction(fd)
      if (res.error) setError(res.error)
      if (ref.current) ref.current.value = ''
    })
  }

  function moveTo(fromId: string, toId: string) {
    if (fromId === toId) return
    const ids = list.map((p) => p.id)
    const from = ids.indexOf(fromId)
    // Dropped on the large photo = make it the main (first) photo.
    const to = toId === MAIN_DROP ? 0 : ids.indexOf(toId)
    if (from < 0 || to < 0 || from === to) return
    ids.splice(from, 1)
    ids.splice(to, 0, fromId)
    setOrder(ids)
    setError(null)
    startTransition(async () => {
      const res = await reorderInventoryPhotosAction(itemId, ids)
      if (res.error) setError(d.reorderFailed)
      setOrder(null)
    })
  }

  /** The photo (or MAIN_DROP) under the pointer, from data-photo-drop. */
  const dropUnder = (x: number, y: number): string | null =>
    (document.elementFromPoint(x, y)?.closest('[data-photo-drop]') as HTMLElement | null)
      ?.dataset.photoDrop ?? null

  const thumbPointer = (id: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (pending || list.length < 2 || e.button !== 0) return
      // Star / remove keep their own clicks.
      if ((e.target as HTMLElement).closest('[data-thumb-action]')) return
      pointer.current = { id, x: e.clientX, y: e.clientY, active: false, over: null }
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
      const p = pointer.current
      if (!p) return
      if (!p.active) {
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return
        p.active = true
      }
      p.over = dropUnder(e.clientX, e.clientY)
      setDrag({ id: p.id, overId: p.over })
    },
    onPointerUp: () => {
      const p = pointer.current
      pointer.current = null
      if (!p?.active) return
      suppressClick.current = true // the click that ends a drag is not a select
      setDrag(null)
      if (p.over) moveTo(p.id, p.over)
    },
    onPointerCancel: () => {
      pointer.current = null
      setDrag(null)
    },
  })

  // The photo open in the viewer (its place in `list`), or null.
  const [viewing, setViewing] = useState<number | null>(null)
  const [viewerPending, startViewer] = useTransition()
  const [viewerError, setViewerError] = useState<string | null>(null)
  const photoForm = (photoId: string) => {
    const fd = new FormData()
    fd.set('photo_id', photoId)
    fd.set('item_id', itemId)
    return fd
  }

  const addCell = (
    <button
      type="button"
      onClick={onPick}
      disabled={pending}
      className={`flex aspect-square flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border bg-card text-sm font-medium text-foreground hover:bg-background disabled:opacity-50 ${FOCUS}`}
    >
      {pending ? <Upload size={18} weight="bold" /> : <Plus size={18} weight="bold" />}
      <span>{pending ? t.common.uploading : t.inventory.addPhoto}</span>
    </button>
  )

  return (
    <section className="rounded-xl border border-border bg-card px-6 pb-6 pt-5">
      <h2 className="mb-4 text-[15px] font-bold text-foreground">
        {t.inventory.sectionPhotos}
      </h2>
      {selected ? (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div
            data-photo-drop={MAIN_DROP}
            className={`relative aspect-[4/3] overflow-hidden rounded-md border bg-background ${
              drag?.overId === MAIN_DROP ? 'border-gold ring-2 ring-gold' : 'border-border'
            }`}
          >
            {selected.signed_url ? (
              <button
                type="button"
                onClick={() => {
                  setViewerError(null)
                  setViewing(list.indexOf(selected))
                }}
                title={t.common.photoStrip.view}
                aria-label={t.common.photoStrip.view}
                className={`absolute inset-0 cursor-zoom-in ${FOCUS}`}
              >
                <Image
                  src={selected.signed_url}
                  alt={selected.caption ?? ''}
                  fill
                  sizes="(max-width: 640px) 100vw, 40vw"
                  unoptimized
                  className="object-contain"
                />
              </button>
            ) : (
              <div className="flex h-full w-full items-center justify-center text-muted">
                <ImageIcon size={32} />
              </div>
            )}
          </div>
          <div className="grid grid-cols-3 content-start gap-2">
            {list.map((p, i) => (
              <div
                key={p.id}
                data-photo-drop={p.id}
                {...thumbPointer(p.id)}
                className={`relative aspect-square touch-none select-none overflow-hidden rounded-md bg-background ${
                  i === 0 ? 'border-2 border-gold' : 'border border-border'
                } ${p.id === selected.id ? 'ring-2 ring-blue ring-offset-1' : ''} ${
                  drag?.id === p.id ? 'opacity-40' : ''
                } ${drag && drag.overId === p.id && drag.id !== p.id ? 'ring-2 ring-gold' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (suppressClick.current) {
                      suppressClick.current = false
                      return
                    }
                    setSelectedId(p.id)
                  }}
                  title={d.showLarge}
                  aria-label={d.showLarge}
                  aria-pressed={p.id === selected.id}
                  className={`absolute inset-0 cursor-grab ${FOCUS}`}
                >
                  {p.signed_url ? (
                    <Image
                      src={p.signed_url}
                      alt={p.caption ?? ''}
                      fill
                      sizes="120px"
                      unoptimized
                      draggable={false}
                      className="object-cover"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-muted">
                      <ImageIcon size={20} />
                    </span>
                  )}
                </button>
                <ThumbActions itemId={itemId} photo={p} isMain={i === 0} />
              </div>
            ))}
            {addCell}
          </div>
        </div>
      ) : (
        <div className="grid max-w-xs grid-cols-3 gap-2">{addCell}</div>
      )}
      <input
        ref={ref}
        type="file"
        accept={PHOTO_ACCEPT}
        onChange={onChange}
        className="sr-only"
        tabIndex={-1}
      />
      {list.length > 1 ? <p className="mt-2 text-xs text-muted">{d.photoDragHint}</p> : null}
      {error ? <div className="mt-2 text-xs text-danger">{error}</div> : null}
      <PhotoViewer
        photos={list.map((p) => ({ path: p.id, url: p.signed_url, name: p.caption ?? '' }))}
        index={viewing}
        onIndex={setViewing}
        edit={{
          busy: viewerPending,
          error: viewerError,
          accept: PHOTO_ACCEPT,
          // The list comes back main-first, so the new main one is the first.
          onMakeMain: (id) =>
            startViewer(async () => {
              await makePhotoPrimaryAction(photoForm(id))
              setViewing(0)
            }),
          onRemove: (id, i) =>
            startViewer(async () => {
              await deleteInventoryPhotoAction(photoForm(id))
              const left = list.length - 1
              setViewing(left === 0 ? null : Math.min(i, left - 1))
            }),
          onReplace: (id, picked) =>
            startViewer(async () => {
              setViewerError(null)
              const fd = photoForm(id)
              fd.set('file', await fitPhotoForUpload(picked))
              const res = await replaceInventoryPhotoAction(fd)
              if (res.error) setViewerError(res.error)
            }),
        }}
      />
    </section>
  )
}

/** Star (make main) and remove, on a thumbnail. */
function ThumbActions({
  itemId,
  photo,
  isMain,
}: {
  itemId: string
  photo: InventoryPhotoItem
  isMain: boolean
}) {
  const { t } = useI18n()
  const [pending, startTransition] = useTransition()
  const form = () => {
    const fd = new FormData()
    fd.set('photo_id', photo.id)
    fd.set('item_id', itemId)
    return fd
  }
  return (
    <div data-thumb-action className="absolute right-1 top-1 flex flex-col gap-1">
      {!isMain ? (
        <button
          type="button"
          onClick={() => startTransition(() => makePhotoPrimaryAction(form()))}
          disabled={pending}
          className="rounded-md bg-card/90 p-1 text-foreground hover:bg-card disabled:opacity-50"
          title={t.inventory.makePrimary}
          aria-label={t.inventory.makePrimary}
        >
          <Star size={14} weight="bold" />
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => startTransition(() => deleteInventoryPhotoAction(form()))}
        disabled={pending}
        className="rounded-md bg-card/90 p-1 text-danger hover:bg-card disabled:opacity-50"
        title={t.common.remove}
        aria-label={t.common.remove}
      >
        <X size={14} weight="bold" />
      </button>
    </div>
  )
}

/** The stones list and the add row. Inside the edit form: no <form>, no named input. */
function StonesPanel({
  itemId,
  stones,
}: {
  itemId: string
  stones: InventoryStoneItem[]
}) {
  const { t } = useI18n()
  const c = t.inventory.certificate
  const [editing, setEditing] = useState<string | null>(null)

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[680px] space-y-3">
        {stones.length === 0 ? null : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {stones.map((s) =>
              editing === s.id ? (
                <li key={s.id} className="p-2">
                  <StoneEditor itemId={itemId} stone={s} onDone={() => setEditing(null)} />
                </li>
              ) : (
                <li key={s.id} className="px-3 py-2 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="grid min-w-0 flex-1 grid-cols-6 gap-x-3">
                      <Cell label={t.inventory.stoneCount} value={String(s.count)} />
                      <Cell label={t.inventory.stoneType} value={s.stone_type ?? '—'} />
                      <Cell label={t.inventory.stoneCut} value={s.cut ?? '—'} />
                      <Cell
                        label={
                          s.is_total_carat
                            ? t.inventory.stoneIsTotalCarat
                            : t.inventory.stoneCarat
                        }
                        value={s.carat == null ? '—' : String(s.carat)}
                      />
                      <Cell label={t.inventory.stoneColor} value={s.color ?? '—'} />
                      <Cell label={t.inventory.stoneClarity} value={s.clarity ?? '—'} />
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => setEditing(s.id)}
                        className="rounded-md border border-border bg-card px-2 py-1 text-xs font-semibold text-foreground hover:border-blue"
                      >
                        {t.common.edit}
                      </button>
                      <DeleteStoneButton stoneId={s.id} itemId={itemId} />
                    </div>
                  </div>
                  {s.certificate || s.certificate_lab || s.certificate_details ? (
                    <div className="mt-2 rounded-md bg-background px-3 py-2">
                      <div className="text-xs uppercase tracking-wide text-muted">{c.title}</div>
                      <div className="font-mono text-foreground">
                        {[s.certificate_lab, s.certificate ? `#${s.certificate}` : null]
                          .filter(Boolean)
                          .join(' ')}
                      </div>
                      {s.certificate_details ? (
                        <p className="mt-1 whitespace-pre-wrap text-foreground">{s.certificate_details}</p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ),
            )}
          </ul>
        )}
        <StoneEditor itemId={itemId} />
      </div>
    </div>
  )
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className="truncate text-foreground">{value}</div>
    </div>
  )
}

function DeleteStoneButton({
  stoneId,
  itemId,
}: {
  stoneId: string
  itemId: string
}) {
  const { t } = useI18n()
  const [pending, startTransition] = useTransition()
  function onClick() {
    const fd = new FormData()
    fd.set('stone_id', stoneId)
    fd.set('item_id', itemId)
    startTransition(() => {
      deleteInventoryStoneAction(fd)
    })
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      className="shrink-0 rounded-md border border-border bg-card px-2 py-1 text-xs text-muted hover:text-danger disabled:opacity-50"
      aria-label={t.common.remove}
      title={t.common.remove}
    >
      <Trash size={12} weight="bold" />
    </button>
  )
}

const EMPTY_STONE = {
  count: '1',
  stone_type: '',
  cut: '',
  carat: '',
  color: '',
  clarity: '',
  is_total_carat: false,
  certificate: '',
  certificate_lab: '',
  certificate_details: '',
}

/** Grading labs offered in the Lab box (any other may be typed). */
const CERT_LABS = ['GIA', 'IGI', 'AGS', 'GCAL', 'HRD', 'EGL', 'GRS', 'Gübelin', 'SSEF', 'AGL']

function stoneDraft(s: InventoryStoneItem): typeof EMPTY_STONE {
  return {
    count: String(s.count),
    stone_type: s.stone_type ?? '',
    cut: s.cut ?? '',
    carat: s.carat == null ? '' : String(s.carat),
    color: s.color ?? '',
    clarity: s.clarity ?? '',
    is_total_carat: s.is_total_carat,
    certificate: s.certificate ?? '',
    certificate_lab: s.certificate_lab ?? '',
    certificate_details: s.certificate_details ?? '',
  }
}

/**
 * The add-stone row, and the same fields to change a stone (`stone` given).
 * It sits inside the item's edit form, so it is NOT a form: its inputs have
 * no name (Save never sends them) and Enter adds / saves the stone instead
 * of saving the item.
 */
function StoneEditor({
  itemId,
  stone,
  onDone,
}: {
  itemId: string
  stone?: InventoryStoneItem
  onDone?: () => void
}) {
  const { t } = useI18n()
  const c = t.inventory.certificate
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [s, setS] = useState(() => (stone ? stoneDraft(stone) : EMPTY_STONE))
  const [showCert, setShowCert] = useState(
    () => !!(stone && (stone.certificate || stone.certificate_lab || stone.certificate_details)),
  )
  const set = (k: Exclude<keyof typeof EMPTY_STONE, 'is_total_carat'>) => (value: string) =>
    setS((cur) => ({ ...cur, [k]: value }))
  const labsId = `cert-labs-${stone?.id ?? 'new'}`

  function save() {
    setError(null)
    const fd = new FormData()
    fd.set('item_id', itemId)
    if (stone) fd.set('stone_id', stone.id)
    fd.set('count', s.count)
    fd.set('stone_type', s.stone_type)
    fd.set('cut', s.cut)
    fd.set('carat', s.carat)
    fd.set('color', s.color)
    fd.set('clarity', s.clarity)
    fd.set('certificate', s.certificate)
    fd.set('certificate_lab', s.certificate_lab)
    fd.set('certificate_details', s.certificate_details)
    if (s.is_total_carat) fd.set('is_total_carat', 'on')
    startTransition(async () => {
      const res = stone ? await updateInventoryStoneAction(fd) : await addInventoryStoneAction(fd)
      if (res.error) {
        setError(res.error === 'validation_failed' ? c.invalid : res.error)
        return
      }
      if (stone) onDone?.()
      else {
        setS(EMPTY_STONE)
        setShowCert(false)
      }
    })
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      save()
    }
  }

  return (
    <div className="space-y-2 rounded-md border border-dashed border-border bg-background p-3">
      <div className="grid grid-cols-7 gap-2">
        <SmallField label={t.inventory.stoneCount} value={s.count} onChange={set('count')} onKeyDown={onKeyDown} type="number" min="1" />
        <SmallField label={t.inventory.stoneType} value={s.stone_type} onChange={set('stone_type')} onKeyDown={onKeyDown} />
        <SmallField label={t.inventory.stoneCut} value={s.cut} onChange={set('cut')} onKeyDown={onKeyDown} />
        <SmallField label={t.inventory.stoneCarat} value={s.carat} onChange={set('carat')} onKeyDown={onKeyDown} type="number" step="0.0001" />
        <SmallField label={t.inventory.stoneColor} value={s.color} onChange={set('color')} onKeyDown={onKeyDown} />
        <SmallField label={t.inventory.stoneClarity} value={s.clarity} onChange={set('clarity')} onKeyDown={onKeyDown} />
        <div className="flex flex-col justify-end gap-1">
          <label className="flex items-center gap-1 text-xs text-foreground">
            <input
              type="checkbox"
              checked={s.is_total_carat}
              onChange={(e) => setS((cur) => ({ ...cur, is_total_carat: e.target.checked }))}
              className="h-3 w-3 rounded border-border"
            />
            {t.inventory.stoneIsTotalCarat}
          </label>
        </div>
      </div>

      {showCert ? (
        <div className="grid grid-cols-[minmax(0,10rem)_minmax(0,14rem)_minmax(0,1fr)] gap-2">
          <datalist id={labsId}>
            {CERT_LABS.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
          <SmallField label={c.lab} value={s.certificate_lab} onChange={set('certificate_lab')} onKeyDown={onKeyDown} list={labsId} maxLength={40} />
          <SmallField label={c.number} value={s.certificate} onChange={set('certificate')} onKeyDown={onKeyDown} maxLength={60} />
          <label className="block space-y-0.5">
            <span className="block text-[10px] uppercase tracking-wide text-muted">{c.details}</span>
            <textarea
              rows={2}
              value={s.certificate_details}
              maxLength={2000}
              placeholder={c.detailsPlaceholder}
              onChange={(e) => set('certificate_details')(e.target.value)}
              className="block min-h-9 w-full rounded border border-border bg-card px-2 py-1 text-sm text-foreground focus:border-blue focus:outline-none"
            />
          </label>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setShowCert(true)}
          className="inline-flex min-h-9 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs font-semibold text-foreground hover:border-blue"
        >
          <Plus size={10} weight="bold" />
          {c.add}
        </button>
      )}

      <div className="flex items-center justify-end gap-2">
        {stone ? (
          <button
            type="button"
            onClick={onDone}
            disabled={pending}
            className="inline-flex min-h-9 items-center rounded-md border border-border bg-card px-3 text-xs font-semibold text-foreground disabled:opacity-50"
          >
            {t.common.cancel}
          </button>
        ) : null}
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="inline-flex min-h-9 items-center justify-center gap-1 rounded-md bg-navy px-3 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
        >
          {stone ? null : <Plus size={10} weight="bold" />}
          {pending ? t.common.saving : stone ? c.saveStone : t.inventory.addStone}
        </button>
      </div>
      {error ? <div className="text-xs text-danger">{error}</div> : null}
    </div>
  )
}

function SmallField({
  label,
  value,
  onChange,
  onKeyDown,
  type = 'text',
  step,
  min,
  list,
  maxLength,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  onKeyDown: (e: React.KeyboardEvent) => void
  type?: string
  step?: string
  min?: string
  list?: string
  maxLength?: number
}) {
  return (
    <label className="block space-y-0.5">
      <span className="block text-[10px] uppercase tracking-wide text-muted">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        step={step}
        min={min}
        list={list}
        maxLength={maxLength}
        className="block min-h-9 w-full rounded border border-border bg-card px-2 py-1 text-sm text-foreground focus:border-blue focus:outline-none"
      />
    </label>
  )
}

function DeleteItemButton({
  itemId,
  status,
}: {
  itemId: string
  status: InventoryStatus
}) {
  const { t } = useI18n()
  const d = t.deletes

  if (status === 'sold' || status === 'used_in_repair') {
    return (
      <span
        className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-3 py-2 text-sm text-muted"
        title={
          status === 'sold' ? t.inventory.deleteBlockedSold : t.inventory.usedInRepairLocked
        }
      >
        <Trash size={14} weight="bold" />
        {t.common.delete}
      </span>
    )
  }

  return (
    <DeleteWithReason
      id={itemId}
      action={deleteInventoryItemAction}
      title={d.itemTitle}
      intro={d.itemIntro}
      reasons={INVENTORY_DELETE_REASONS.map((r) => ({ value: r, label: d.itemReasons[r] }))}
      errorText={(code) => deleteErrorText(t, code)}
    />
  )
}

/**
 * The spot market price the day the piece was added (patches/0285): gold
 * pieces keep the gold spot, silver pieces the silver spot, per troy ounce.
 * Nothing for any other metal. Written by the database only.
 */
function SpotAtAdd({ item }: { item: ItemRecord }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const s = t.inventory.spotAtAdd
  const family = meltMetalFromItem(item.metal)
  const kept = item.spot_at_add_metal === 'gold' || item.spot_at_add_metal === 'silver'
  if (!kept && family !== 'gold' && family !== 'silver') return null

  if (!kept) {
    return (
      <div className="rounded-md bg-background px-3 py-2 text-sm">
        <div className="text-xs font-semibold text-text-secondary">
          {family === 'gold' ? s.goldTitle : s.silverTitle}
        </div>
        <p className="text-muted">{s.notKept}</p>
      </div>
    )
  }
  return (
    <div className="rounded-md bg-background px-3 py-2 text-sm">
      <div className="text-xs font-semibold text-text-secondary">
        {item.spot_at_add_metal === 'gold' ? s.goldTitle : s.silverTitle}
      </div>
      <div className="font-mono font-semibold text-foreground">
        {s.perOz.replace('{amount}', formatMoney(toMoney(item.spot_at_add_oz)))}
      </div>
      {item.spot_at_add_fetched_at ? (
        <div className="text-xs text-muted">
          {s.asOf.replace('{when}', shortDateTime(item.spot_at_add_fetched_at, timeZone))}
        </div>
      ) : null}
    </div>
  )
}

/** The melt value block at the foot of Pricing (rail). */
function MeltBlock({ melt }: { melt: InventoryMeltSummary }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  return (
    <div className="rounded-md border border-border bg-background p-3 text-sm">
      <div className="mb-2 text-xs font-semibold text-text-secondary">
        {t.spotPrices.meltPanelTitle}
      </div>
      <dl className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-muted">{t.spotPrices.estimatedMelt}</dt>
          <dd className="font-mono text-base font-semibold text-foreground">
            {formatMoney(melt.full_value)}
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-muted">
            {t.spotPrices.youPay}{' '}
            <span className="font-mono text-xs">
              ({t.spotPrices.payRateBadge.replace('{pct}', String(r2(melt.multiplier * 100)))})
            </span>
          </dt>
          <dd className="font-mono font-semibold text-foreground">{formatMoney(melt.value)}</dd>
        </div>
        {melt.pure ? (
          <div className="flex items-baseline justify-between gap-2 border-t border-border pt-1.5">
            <dt className="text-muted">
              {t.spotPrices.spotTodayLabel.replace(
                '{purity}',
                t.spotPrices.purities[melt.pure.purity] ?? melt.pure.purity,
              )}
            </dt>
            <dd className="text-right font-mono text-foreground">
              <span className="font-semibold">{t.spotPrices.todayPerOz.replace('{amount}', formatMoney(melt.pure.per_oz))}</span>
              <span className="block text-xs text-muted">
                {t.spotPrices.todayPerGram.replace('{amount}', formatMoney(melt.pure.per_gram))}
              </span>
            </dd>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between gap-2">
          <dt className="text-muted">{t.spotPrices.spotPerGramLabel}</dt>
          <dd className="font-mono text-foreground">
            {formatMoney(melt.spot_per_gram)} · {t.spotPrices.purities[melt.purity] ?? melt.purity}
          </dd>
        </div>
      </dl>
      <div className="mt-2 text-xs text-muted">
        {t.spotPrices.lastFetched}: {shortDateTime(melt.fetched_at, timeZone)}
        <span className="ml-2 font-mono text-muted/80">({melt.source})</span>
      </div>
    </div>
  )
}
