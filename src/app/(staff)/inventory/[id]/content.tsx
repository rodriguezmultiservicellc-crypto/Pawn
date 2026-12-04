'use client'

import { useActionState, useRef, useState, useTransition } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { DeleteWithReason } from '@/components/deletes/DeleteWithReason'
import { INVENTORY_DELETE_REASONS } from '@/lib/deletes/rules'
import { deleteErrorText } from '@/lib/deletes/messages'
import {
  ArrowLeft,
  HandCoins,
  Image as ImageIcon,
  Plus,
  Star,
  StarFour,
  Storefront,
  Trash,
  Upload,
  UploadSimple,
  TiktokLogo,
  InstagramLogo,
  Warning,
  X,
} from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { fitPhotoForUpload } from '@/lib/uploads/fit-photo'
import { formatMoney, shortDateTime } from '@/lib/format/money'
import { r2 } from '@/lib/money'
import { splitConsignment, toMoney } from '@/lib/consignment/math'
import { isSolidMetal } from '@/lib/spot-prices/purity'
import {
  InventoryFormFields,
  type ConsignorOption,
  type InventoryFieldValues,
} from '@/components/inventory/InventoryFormFields'
import {
  addInventoryStoneAction,
  deleteInventoryItemAction,
  deleteInventoryPhotoAction,
  deleteInventoryStoneAction,
  makePhotoPrimaryAction,
  replaceInventoryPhotoAction,
  updateInventoryItemAction,
  uploadInventoryPhotoAction,
  type UpdateInventoryItemState,
} from './actions'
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
import type {
  InventoryCategory,
  InventoryLocation,
  InventorySource,
  InventoryStatus,
  MetalPurity,
  MetalType,
} from '@/types/database-aliases'
import { useShopTimeZone } from '@/lib/format/shop-time-context'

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
  certificate: string | null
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
  created_at: string
  updated_at: string
}

/** Display names for inventory_items.import_source (brand names, not translated). */
const IMPORT_SOURCE_NAMES: Record<string, string> = { lightspeed: 'Lightspeed' }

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
  }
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
  canDelete = false,
  storeUrl = null,
}: {
  /** The piece's online store page; null when the store does not show it. */
  storeUrl?: string | null
  /** 'inventory.delete' (patches/0159, 0191). */
  canDelete?: boolean
  /** A firearm: its gun-log line + the buyer's 4473 before sale (FirearmSaleCard, patches/0153). */
  firearm?: React.ReactNode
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
    tags: item.tags ?? [],
    tiktok_url: item.tiktok_url,
    instagram_url: item.instagram_url,
    is_hidden_from_catalog: item.is_hidden_from_catalog ?? false,
    layaway_allowed: item.layaway_allowed,
    consignor_id: item.consignor_id,
    consignment_commission_pct: asFieldStr(item.consignment_commission_pct),
    consignment_min_price: asFieldStr(item.consignment_min_price),
    consignment_expires_on: item.consignment_expires_on,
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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Link
          href="/inventory"
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ArrowLeft size={14} weight="bold" />
          {t.inventory.backToList}
        </Link>
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-muted">{item.sku}</span>
          <PrintTagsMenu
            kind="inventory"
            target={{ ids: item.id }}
            choices={tagChoices}
            label={t.tags.print}
            compact
          />
        </div>
      </div>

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

      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-2xl font-bold">{item.description}</h1>
        {/* Consigned goods are not the shop's property, and the register
            refuses a line under the agreed floor. Say both here, where a
            clerk looks before quoting a price. */}
        {item.consignor_id ? (
          <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-3 py-1 text-xs text-foreground">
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
          <span className="inline-flex items-center gap-2 rounded-full border border-info/30 bg-info/5 px-3 py-1 text-xs text-foreground">
            <UploadSimple size={14} weight="bold" className="text-info" />
            {t.inventory.importedBadge
              .replace('{source}', IMPORT_SOURCE_NAMES[imported.source] ?? imported.source)
              .replace('{date}', imported.date)}
          </span>
        ) : null}
        {storeUrl ? (
          <a
            href={storeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-blue hover:underline"
          >
            <Storefront size={14} weight="bold" />
            {t.inventory.onlineStoreLink}
          </a>
        ) : null}
        {item.tiktok_url ? (
          <a
            href={item.tiktok_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-blue hover:underline"
          >
            <TiktokLogo size={14} weight="bold" />
            {t.inventory.tiktokUrl}
          </a>
        ) : null}
        {item.instagram_url ? (
          <a
            href={item.instagram_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-blue hover:underline"
          >
            <InstagramLogo size={14} weight="bold" />
            {t.inventory.instagramUrl}
          </a>
        ) : null}
      </div>

      {item.status === 'used_in_repair' ? (
        <p className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground">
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

      {firearm}

      <PhotosPanel itemId={item.id} photos={photos} />

      {melt ? <MeltPanel melt={melt} /> : null}
      {!isSolidMetal(item.coating) ? (
        <p className="inline-flex items-start gap-2 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-foreground">
          <Warning size={14} weight="bold" className="mt-0.5 shrink-0 text-warning" />
          <span>{t.inventory.coatingWarning}</span>
        </p>
      ) : null}

      {state.error ? (
        <div className="rounded-md border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {state.error === 'item_used_in_repair' ? t.inventory.usedInRepairLocked : state.error}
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

      <form action={formAction} className="space-y-6">
        <input type="hidden" name="id" value={item.id} />
        <input
          type="hidden"
          name="__current_sold_at"
          value={item.sold_at ?? ''}
        />
        <InventoryFormFields
          key={formGen}
          initial={initial}
          fieldError={fieldError}
          isEdit
          consignmentEnabled={consignmentEnabled}
          consignors={consignors}
          defaultCommissionPct={defaultCommissionPct}
          targetMarginPct={targetMarginPct}
        />

        <div className="flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-gold px-4 py-2 text-navy font-medium hover:bg-gold-2 disabled:opacity-50"
          >
            {pending ? t.common.saving : t.inventory.submitUpdate}
          </button>
        </div>
      </form>

      {/* Outside the edit form: the delete dialog has a form of its own. */}
      {canDelete ? (
        <div className="flex justify-end">
          <DeleteItemButton itemId={item.id} status={item.status} />
        </div>
      ) : null}

      <StonesPanel itemId={item.id} stones={stones} />

      <div id="ebay">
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
    </div>
  )
}

function PhotosPanel({
  itemId,
  photos,
}: {
  itemId: string
  photos: InventoryPhotoItem[]
}) {
  const { t } = useI18n()
  const ref = useRef<HTMLInputElement>(null)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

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

  // The photo open in the viewer (its place in `photos`), or null.
  const [viewing, setViewing] = useState<number | null>(null)
  const [viewerPending, startViewer] = useTransition()
  const [viewerError, setViewerError] = useState<string | null>(null)
  const photoForm = (photoId: string) => {
    const fd = new FormData()
    fd.set('photo_id', photoId)
    fd.set('item_id', itemId)
    return fd
  }

  return (
    <fieldset className="rounded-xl border border-border bg-card p-4">
      <legend className="px-1 text-sm font-semibold text-foreground">
        {t.inventory.sectionPhotos}
      </legend>
      <div className="mt-2 space-y-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {photos.map((p, i) => (
            <PhotoTile
              key={p.id}
              itemId={itemId}
              photo={p}
              onOpen={() => {
                setViewerError(null)
                setViewing(i)
              }}
            />
          ))}
          <button
            type="button"
            onClick={onPick}
            disabled={pending}
            className="flex aspect-square flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border bg-card text-sm font-medium text-foreground hover:bg-background hover:text-foreground disabled:opacity-50"
          >
            <Upload size={20} weight="bold" />
            <span>{pending ? t.common.uploading : t.inventory.addPhoto}</span>
          </button>
          <input
            ref={ref}
            type="file"
            accept={PHOTO_ACCEPT}
            onChange={onChange}
            className="sr-only"
          />
        </div>
        {error ? <div className="text-xs text-danger">{error}</div> : null}
      </div>
      <PhotoViewer
        photos={photos.map((p) => ({ path: p.id, url: p.signed_url, name: p.caption ?? '' }))}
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
              const left = photos.length - 1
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
    </fieldset>
  )
}

function PhotoTile({
  itemId,
  photo,
  onOpen,
}: {
  itemId: string
  photo: InventoryPhotoItem
  /** Opens this photo big in the viewer. */
  onOpen: () => void
}) {
  const { t } = useI18n()
  const [pending, startTransition] = useTransition()

  function makePrimary() {
    const fd = new FormData()
    fd.set('photo_id', photo.id)
    fd.set('item_id', itemId)
    startTransition(() => {
      makePhotoPrimaryAction(fd)
    })
  }
  function remove() {
    const fd = new FormData()
    fd.set('photo_id', photo.id)
    fd.set('item_id', itemId)
    startTransition(() => {
      deleteInventoryPhotoAction(fd)
    })
  }

  return (
    <div className="relative aspect-square overflow-hidden rounded-md border border-border bg-background">
      {photo.signed_url ? (
        <button
          type="button"
          onClick={onOpen}
          title={t.common.photoStrip.view}
          aria-label={t.common.photoStrip.view}
          className={`absolute inset-0 cursor-zoom-in ${FOCUS}`}
        >
          <Image
            src={photo.signed_url}
            alt={photo.caption ?? ''}
            fill
            sizes="(max-width: 640px) 50vw, 25vw"
            unoptimized
            className="object-cover"
          />
        </button>
      ) : (
        <div className="flex h-full w-full items-center justify-center text-muted">
          <ImageIcon size={24} />
        </div>
      )}
      {photo.is_primary ? (
        <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-gold px-2 py-0.5 text-xs font-medium text-navy">
          <StarFour size={10} weight="fill" />
          {t.inventory.primary}
        </span>
      ) : null}
      <div className="absolute right-1 top-1 flex flex-col gap-1">
        {!photo.is_primary ? (
          <button
            type="button"
            onClick={makePrimary}
            disabled={pending}
            className="rounded-md bg-card/90 p-1 text-foreground hover:bg-card disabled:opacity-50"
            title={t.inventory.makePrimary}
          >
            <Star size={14} weight="bold" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          className="rounded-md bg-card/90 p-1 text-danger hover:bg-card disabled:opacity-50"
          title={t.common.remove}
        >
          <X size={14} weight="bold" />
        </button>
      </div>
    </div>
  )
}

function StonesPanel({
  itemId,
  stones,
}: {
  itemId: string
  stones: InventoryStoneItem[]
}) {
  const { t } = useI18n()

  return (
    <fieldset className="rounded-xl border border-border bg-card p-4">
      <legend className="px-1 text-sm font-semibold text-foreground">
        {t.inventory.sectionStones}
      </legend>
      <div className="mt-2 space-y-3">
        {stones.length === 0 ? (
          <p className="text-sm text-muted">—</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {stones.map((s) => (
              <li
                key={s.id}
                className="flex items-start justify-between gap-2 px-3 py-2 text-sm"
              >
                <div className="min-w-0 flex-1 grid grid-cols-2 gap-x-3 md:grid-cols-6">
                  <Cell label={t.inventory.stoneCount} value={String(s.count)} />
                  <Cell
                    label={t.inventory.stoneType}
                    value={s.stone_type ?? '—'}
                  />
                  <Cell label={t.inventory.stoneCut} value={s.cut ?? '—'} />
                  <Cell
                    label={
                      s.is_total_carat
                        ? t.inventory.stoneIsTotalCarat
                        : t.inventory.stoneCarat
                    }
                    value={s.carat == null ? '—' : String(s.carat)}
                  />
                  <Cell
                    label={t.inventory.stoneColor}
                    value={s.color ?? '—'}
                  />
                  <Cell
                    label={t.inventory.stoneClarity}
                    value={s.clarity ?? '—'}
                  />
                </div>
                <DeleteStoneButton stoneId={s.id} itemId={itemId} />
              </li>
            ))}
          </ul>
        )}
        <AddStoneForm itemId={itemId} />
      </div>
    </fieldset>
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
      aria-label="delete"
    >
      <Trash size={12} weight="bold" />
    </button>
  )
}

function AddStoneForm({ itemId }: { itemId: string }) {
  const { t } = useI18n()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const formRef = useRef<HTMLFormElement>(null)

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    const fd = new FormData(e.currentTarget)
    fd.set('item_id', itemId)
    startTransition(async () => {
      const res = await addInventoryStoneAction(fd)
      if (res.error) {
        setError(res.error)
      } else {
        formRef.current?.reset()
      }
    })
  }

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="grid grid-cols-2 gap-2 rounded-md border border-dashed border-border bg-background p-3 md:grid-cols-7"
    >
      <SmallField
        label={t.inventory.stoneCount}
        name="count"
        type="number"
        defaultValue="1"
        min="1"
      />
      <SmallField label={t.inventory.stoneType} name="stone_type" />
      <SmallField label={t.inventory.stoneCut} name="cut" />
      <SmallField
        label={t.inventory.stoneCarat}
        name="carat"
        type="number"
        step="0.0001"
      />
      <SmallField label={t.inventory.stoneColor} name="color" />
      <SmallField label={t.inventory.stoneClarity} name="clarity" />
      <div className="col-span-2 flex items-end justify-between gap-2 md:col-span-1">
        <label className="flex items-center gap-1 text-xs text-foreground">
          <input
            type="checkbox"
            name="is_total_carat"
            value="on"
            className="h-3 w-3 rounded border-border"
          />
          {t.inventory.stoneIsTotalCarat}
        </label>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-1 rounded-md bg-navy px-2 py-1 text-xs text-white hover:opacity-90 disabled:opacity-50"
        >
          <Plus size={10} weight="bold" />
          {pending ? t.common.saving : t.inventory.addStone}
        </button>
      </div>
      {error ? (
        <div className="col-span-full text-xs text-danger">{error}</div>
      ) : null}
    </form>
  )
}

function SmallField({
  label,
  name,
  type = 'text',
  defaultValue,
  step,
  min,
}: {
  label: string
  name: string
  type?: string
  defaultValue?: string
  step?: string
  min?: string
}) {
  return (
    <label className="block space-y-0.5">
      <span className="block text-[10px] uppercase tracking-wide text-muted">
        {label}
      </span>
      <input
        type={type}
        name={name}
        defaultValue={defaultValue}
        step={step}
        min={min}
        className="block w-full rounded border border-border bg-card px-2 py-1 text-sm text-foreground focus:border-blue focus:outline-none"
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

function MeltPanel({ melt }: { melt: InventoryMeltSummary }) {
  const timeZone = useShopTimeZone()
  const { t } = useI18n()
  const formatUsd = (n: number) =>
    n.toLocaleString('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  return (
    <fieldset className="rounded-xl border border-border bg-card p-4">
      <legend className="px-1 text-sm font-semibold text-foreground">
        {t.spotPrices.meltPanelTitle}
      </legend>
      <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <div className="text-xs text-muted">{t.spotPrices.estimatedMelt}</div>
          <div className="font-mono text-lg font-semibold text-foreground">
            {formatUsd(melt.full_value)}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted">{t.spotPrices.youPay}</div>
          <div className="font-mono text-lg font-semibold text-foreground">
            {formatUsd(melt.value)}
          </div>
          <div className="font-mono text-xs text-muted">
            {t.spotPrices.payRateBadge.replace('{pct}', String(r2(melt.multiplier * 100)))}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted">{t.spotPrices.spotPerGramLabel}</div>
          <div className="font-mono text-sm text-foreground">
            {formatUsd(melt.spot_per_gram)}
          </div>
        </div>
        <div>
          <div className="text-xs text-muted">{t.spotPrices.purityResolved}</div>
          <div className="font-mono text-sm text-foreground">
            {t.spotPrices.purities[melt.purity] ?? melt.purity}
          </div>
        </div>
      </div>
      <div className="mt-2 text-xs text-muted">
        {t.spotPrices.lastFetched}: {shortDateTime(melt.fetched_at, timeZone)}
        <span className="ml-2 font-mono text-muted/80">({melt.source})</span>
      </div>
    </fieldset>
  )
}
