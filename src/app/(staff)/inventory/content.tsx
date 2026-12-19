'use client'

import { useState, useTransition } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { Broadcast, Handshake, InstagramLogo, MagnifyingGlass, Plus, Image as ImageIcon, Storefront, Tag, Trash, Warning } from '@phosphor-icons/react'
import { useI18n } from '@/lib/i18n/context'
import { ChannelBulkMenu } from '@/components/channels/ChannelBulkMenu'
import type { ChannelSummary } from '@/lib/channels/types'
import { inventorySourceLabel } from '@/lib/inventory/source-label'
import { categoryLabel, inventoryStatusLabel } from '@/lib/inventory/labels'
import { COATINGS, isSolidMetal, type Coating } from '@/lib/spot-prices/purity'
import {
  INVENTORY_CONDITIONS,
  type InventoryCondition,
} from '@/components/inventory/InventoryFormFields'
import type {
  InventoryCategory,
  InventorySource,
  InventoryStatus,
} from '@/types/database-aliases'
import PrintTagsMenu from '@/components/labels/PrintTagsMenu'
import type { TemplateChoice } from '@/lib/labels/templates'
import { resolveScanAction } from '../scan-actions'

/** Same cap as the print route (lib/labels/load MAX_TAGS_PER_PRINT). */
const MAX_TAG_SELECTION = 200

export type InventoryConditionFilter = InventoryCondition | ''
/** 'coated' = any coating other than 'none'. */
export type InventoryCoatingFilter = Coating | 'coated' | ''

export type InventoryListRow = {
  id: string
  sku: string
  description: string
  category: InventoryCategory
  brand: string | null
  model: string | null
  serial_number: string | null
  source: InventorySource
  status: InventoryStatus
  list_price: number | string | null
  sale_price: number | string | null
  created_at: string
  thumb_url: string | null
  // patches/0067
  coating: Coating | null
  condition: InventoryCondition | null
  legacy_code: string | null
  shelf_location: string | null
  tag_printed_at: string | null
  karat: string | null
  weight_grams: number | string | null
  /** Available pieces of the same item (inventory_items.same_item_key, 0223). */
  qty_available: number
  /** The item this piece is (same_item_key) — opens the item's pieces. */
  item_key: string
  /** Grouped list: how many pieces of this item matched the filters. */
  pieces: number | null
  /** Showing on the online store now (public_catalog_items). */
  online: boolean
  /** The piece has an active RFID tag (rfid_tagged, patches/0261). */
  rfid_tagged: boolean
  /** On memo from a vendor (patches/0325): the vendor's until it sells. */
  on_memo: boolean
}

const STATUS_BADGE: Record<InventoryStatus, { bg: string; text: string }> = {
  available: { bg: 'bg-success/10 border-success/30', text: 'text-success' },
  held: { bg: 'bg-warning/10 border-warning/30', text: 'text-warning' },
  sold: { bg: 'bg-background border-border', text: 'text-muted' },
  scrapped: { bg: 'bg-background border-border', text: 'text-muted' },
  // 'transferred' rows are mid-transfer (held by a pending request).
  // Use warning amber to make the lock obvious; the row links to its
  // related transfer rather than the item detail.
  transferred: { bg: 'bg-warning/10 border-warning/30', text: 'text-warning' },
  returned: { bg: 'bg-warning/10 border-warning/30', text: 'text-warning' },
  used_in_repair: { bg: 'bg-background border-border', text: 'text-muted' },
}

export default function InventoryContent({
  items,
  total,
  page,
  pageSize,
  query,
  statusFilter,
  sourceFilter,
  categoryFilter,
  conditionFilter,
  coatingFilter,
  needsTag,
  needsRfid = false,
  rfidOn = false,
  canTagRfid = false,
  onlineOnly,
  showOnlineFilter,
  memoOnly = false,
  canMemo = false,
  tagChoices,
  canSeeDeleted = false,
  socialPosts = false,
  grouped,
  itemKey,
  channels = null,
}: {
  /** Sales channels for Publish to / Remove from (patches/0275); null = no 'integrations.channels'. */
  channels?: ChannelSummary[] | null
  /** One row per item (default) vs one per piece (patches/0223). */
  grouped: boolean
  /** Showing one item's pieces (?item=). */
  itemKey: string
  items: InventoryListRow[]
  /** Rows matching the filters, all pages. */
  total: number
  page: number
  pageSize: number
  query: string
  statusFilter: InventoryStatus | ''
  sourceFilter: InventorySource | ''
  categoryFilter: InventoryCategory | ''
  conditionFilter: InventoryConditionFilter
  coatingFilter: InventoryCoatingFilter
  needsTag: boolean
  /** ?rfid=needed: stock with no RFID tag (patches/0261; always one row per piece). */
  needsRfid?: boolean
  /** The store has RFID on (settings.rfid_enabled). */
  rfidOn?: boolean
  /** 'inventory.rfid_tags': the Tag pieces button. */
  canTagRfid?: boolean
  /** Only what the online store shows (?online=1, patches/0240). */
  onlineOnly: boolean
  /** The store has something online, or the filter is on. */
  showOnlineFilter: boolean
  /** Only pieces on memo (?memo=1, patches/0325). */
  memoOnly?: boolean
  /** 'inventory.memo': the Memo filter is offered. */
  canMemo?: boolean
  tagChoices: TemplateChoice[]
  /** 'inventory.delete' (patches/0159, 0191). */
  canSeeDeleted?: boolean
  /** Instagram posts (patches/0336): the store has social posting on and the person may post or manage. */
  socialPosts?: boolean
}) {
  const { t } = useI18n()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [searchInput, setSearchInput] = useState(query)
  const [pending, startTransition] = useTransition()
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [lookingUp, setLookingUp] = useState(false)

  function toggleRow(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else if (next.size < MAX_TAG_SELECTION) next.add(id)
      return next
    })
  }
  const pageIds = items.map((i) => i.id).slice(0, MAX_TAG_SELECTION)
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id))
  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(pageIds))
  }
  // Selected ids in list order, so tags print in the order shown.
  const selectedIds = items.filter((i) => selected.has(i.id)).map((i) => i.id)

  function pushParams(next: Record<string, string | null>) {
    const sp = new URLSearchParams(searchParams.toString())
    // A new search or filter starts again at page 1.
    if (!('page' in next)) sp.delete('page')
    for (const [k, v] of Object.entries(next)) {
      if (v == null || v === '') sp.delete(k)
      else sp.set(k, v)
    }
    startTransition(() => {
      router.push(`/inventory${sp.toString() ? `?${sp.toString()}` : ''}`)
    })
  }

  // A scanner types the tag's code and presses Enter: an exact code opens
  // the record (item, pawn ticket, repair ticket); anything else searches.
  // A code is one word, so a search of several words skips the lookup.
  async function onSearchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const q = searchInput.trim()
    if (q && !/\s/.test(q)) {
      setLookingUp(true)
      try {
        const hit = await resolveScanAction(q)
        if (hit.kind !== 'none') {
          router.push(hit.href)
          return
        }
      } finally {
        setLookingUp(false)
      }
    }
    pushParams({ q })
  }

  const hasFilter =
    !!query ||
    !!statusFilter ||
    !!sourceFilter ||
    !!categoryFilter ||
    !!conditionFilter ||
    !!coatingFilter ||
    needsTag ||
    needsRfid ||
    onlineOnly ||
    memoOnly

  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const firstRow = (page - 1) * pageSize + 1

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold">{t.inventory.title}</h1>
        <div className="flex items-center gap-2">
          {rfidOn && canTagRfid ? (
            <Link
              href="/inventory/tag-pieces"
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-4 py-2 font-medium text-foreground hover:border-blue"
            >
              <Broadcast size={16} weight="bold" />
              <span>{t.tags.rfid.tagPieces}</span>
            </Link>
          ) : null}
          {socialPosts ? (
            <Link
              href="/inventory/social"
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-4 py-2 font-medium text-foreground hover:border-blue"
            >
              <InstagramLogo size={16} weight="bold" />
              <span>{t.socialPosts.listLink}</span>
            </Link>
          ) : null}
          {canSeeDeleted ? (
            <Link
              href="/inventory/deleted"
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-4 py-2 font-medium text-foreground hover:border-blue"
            >
              <Trash size={16} weight="bold" />
              <span>{t.deletes.deletedFilter}</span>
            </Link>
          ) : null}
          <Link
            href="/inventory/new"
            className="inline-flex items-center gap-1 rounded-md bg-gold px-4 py-2 text-navy font-medium hover:bg-gold-2"
          >
            <Plus size={16} weight="bold" />
            <span>{t.inventory.new}</span>
          </Link>
        </div>
      </div>

      {itemKey ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue/30 bg-blue/5 px-4 py-3 text-sm">
          <span className="font-semibold text-foreground">
            {t.inventory.itemPiecesTitle.replace('{n}', String(total))}
          </span>
          <button
            type="button"
            onClick={() => pushParams({ item: null })}
            className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:border-blue"
          >
            {t.inventory.backToItems}
          </button>
        </div>
      ) : (
        <div className="inline-flex rounded-md border border-border bg-card p-0.5 text-sm" role="group">
          <button
            type="button"
            aria-pressed={grouped}
            onClick={() => pushParams({ pieces: null })}
            className={`rounded px-3 py-1.5 ${grouped ? 'bg-navy font-semibold text-white' : 'text-foreground hover:bg-background'}`}
          >
            {t.inventory.viewByItem}
          </button>
          <button
            type="button"
            aria-pressed={!grouped}
            onClick={() => pushParams({ pieces: '1' })}
            className={`rounded px-3 py-1.5 ${!grouped ? 'bg-navy font-semibold text-white' : 'text-foreground hover:bg-background'}`}
          >
            {t.inventory.viewEveryPiece}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
        <form
          onSubmit={onSearchSubmit}
          className="sm:col-span-5 flex items-center gap-2"
        >
          <div className="relative flex-1">
            <MagnifyingGlass
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t.inventory.searchPlaceholder}
              className="block w-full rounded-md border border-border bg-card py-2 pl-9 pr-3 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
            />
          </div>
          <button
            type="submit"
            disabled={pending || lookingUp}
            className="rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background hover:text-foreground disabled:opacity-50"
          >
            {t.common.search}
          </button>
        </form>

        <select
          value={statusFilter}
          onChange={(e) => pushParams({ status: e.target.value })}
          className="sm:col-span-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
        >
          <option value="">{t.common.all} — {t.inventory.statusColumn}</option>
          <option value="available">{t.inventory.statusAvailable}</option>
          <option value="held">{t.inventory.statusHeld}</option>
          <option value="sold">{t.inventory.statusSold}</option>
          <option value="scrapped">{t.inventory.statusScrapped}</option>
          <option value="transferred">{t.inventory.statusTransferred}</option>
          <option value="returned">{t.inventory.statusReturned}</option>
          <option value="used_in_repair">{t.inventory.statusUsedInRepair}</option>
        </select>

        <select
          value={sourceFilter}
          onChange={(e) => pushParams({ source: e.target.value })}
          className="sm:col-span-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
        >
          <option value="">{t.common.all} — {t.inventory.sourceColumn}</option>
          <option value="bought">{t.inventory.sourceBought}</option>
          <option value="pawn_forfeit">{t.inventory.sourcePawnForfeit}</option>
          <option value="consigned">{t.inventory.sourceConsigned}</option>
          <option value="new_stock">{t.inventory.sourceNewStock}</option>
          <option value="repair_excess">{t.inventory.sourceRepairExcess}</option>
          <option value="abandoned_repair">
            {t.inventory.sourceAbandonedRepair}
          </option>
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => pushParams({ category: e.target.value })}
          className="sm:col-span-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
        >
          <option value="">
            {t.common.all} — {t.inventory.categoryColumn}
          </option>
          <option value="ring">{t.inventory.catRing}</option>
          <option value="necklace">{t.inventory.catNecklace}</option>
          <option value="bracelet">{t.inventory.catBracelet}</option>
          <option value="earrings">{t.inventory.catEarrings}</option>
          <option value="pendant">{t.inventory.catPendant}</option>
          <option value="chain">{t.inventory.catChain}</option>
          <option value="watch">{t.inventory.catWatch}</option>
          <option value="coin">{t.inventory.catCoin}</option>
          <option value="bullion">{t.inventory.catBullion}</option>
          <option value="loose_stone">{t.inventory.catLooseStone}</option>
          <option value="electronics">{t.inventory.catElectronics}</option>
          <option value="tool">{t.inventory.catTool}</option>
          <option value="instrument">{t.inventory.catInstrument}</option>
          <option value="firearm">{t.inventory.catFirearm}</option>
          <option value="other">{t.inventory.catOther}</option>
        </select>

        <select
          value={conditionFilter}
          onChange={(e) => pushParams({ condition: e.target.value })}
          className="sm:col-span-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
        >
          <option value="">
            {t.common.all} — {t.inventory.condition}
          </option>
          {INVENTORY_CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {t.inventory.conditions[c]}
            </option>
          ))}
        </select>

        <select
          value={coatingFilter}
          onChange={(e) => pushParams({ coating: e.target.value })}
          className="sm:col-span-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-blue focus:outline-none focus:ring-2 focus:ring-blue/10"
        >
          <option value="">
            {t.common.all} — {t.inventory.coating}
          </option>
          <option value="coated">{t.inventory.coatedAny}</option>
          {COATINGS.map((c) => (
            <option key={c} value={c}>
              {t.inventory.coatings[c]}
            </option>
          ))}
        </select>

        <button
          type="button"
          aria-pressed={needsTag}
          onClick={() => pushParams({ tag: needsTag ? null : 'needed' })}
          className={`sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm ${
            needsTag
              ? 'border-gold bg-gold/10 font-semibold text-foreground'
              : 'border-border bg-card text-foreground hover:bg-background'
          }`}
        >
          <Tag size={14} weight={needsTag ? 'fill' : 'regular'} />
          {t.tags.needsTag}
        </button>

        {rfidOn || needsRfid ? (
          <button
            type="button"
            aria-pressed={needsRfid}
            onClick={() => pushParams({ rfid: needsRfid ? null : 'needed' })}
            className={`sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm ${
              needsRfid
                ? 'border-gold bg-gold/10 font-semibold text-foreground'
                : 'border-border bg-card text-foreground hover:bg-background'
            }`}
          >
            <Broadcast size={14} weight={needsRfid ? 'fill' : 'regular'} />
            {t.tags.rfid.needsRfid}
          </button>
        ) : null}

        {showOnlineFilter ? (
          <button
            type="button"
            aria-pressed={onlineOnly}
            title={t.inventory.onlineFilterHelp}
            onClick={() => pushParams({ online: onlineOnly ? null : '1' })}
            className={`sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm ${
              onlineOnly
                ? 'border-gold bg-gold/10 font-semibold text-foreground'
                : 'border-border bg-card text-foreground hover:bg-background'
            }`}
          >
            <Storefront size={14} weight={onlineOnly ? 'fill' : 'regular'} />
            {t.inventory.onlineBadge}
          </button>
        ) : null}

        {canMemo || memoOnly ? (
          <button
            type="button"
            aria-pressed={memoOnly}
            title={t.memo.filterHelp}
            onClick={() => pushParams({ memo: memoOnly ? null : '1' })}
            className={`sm:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-sm ${
              memoOnly
                ? 'border-gold bg-gold/10 font-semibold text-foreground'
                : 'border-border bg-card text-foreground hover:bg-background'
            }`}
          >
            <Handshake size={14} weight={memoOnly ? 'fill' : 'regular'} />
            {t.memo.billTag}
          </button>
        ) : null}

        {hasFilter ? (
          <button
            type="button"
            onClick={() => {
              setSearchInput('')
              pushParams({
                q: null,
                status: null,
                source: null,
                category: null,
                condition: null,
                coating: null,
                tag: null,
                online: null,
                memo: null,
              })
            }}
            className="sm:col-span-1 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground hover:bg-background hover:text-foreground"
          >
            {t.common.clear}
          </button>
        ) : null}
      </div>

      {selectedIds.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gold/40 bg-gold/5 px-4 py-2">
          <span className="text-sm font-semibold text-foreground">
            {t.tags.selectedCount.replace('{count}', String(selectedIds.length))}
          </span>
          <PrintTagsMenu
            kind="inventory"
            target={{ ids: selectedIds.join(',') }}
            choices={tagChoices}
            label={t.tags.printSelected.replace('{count}', String(selectedIds.length))}
            onPrinted={() => {
              setSelected(new Set())
              // The print stamps tag_printed_at; refresh once it has run.
              setTimeout(() => router.refresh(), 2500)
            }}
          />
          {channels ? <ChannelBulkMenu channels={channels} itemIds={selectedIds} /> : null}
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="text-sm text-muted hover:text-foreground"
          >
            {t.tags.clearSelection}
          </button>
          {items.length > MAX_TAG_SELECTION ? (
            <span className="text-xs text-muted">
              {t.tags.maxSelected.replace('{max}', String(MAX_TAG_SELECTION))}
            </span>
          ) : null}
        </div>
      ) : null}

      {items.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-12 text-center">
          <p className="text-muted">
            {hasFilter ? t.inventory.emptyForFilter : t.inventory.empty}
          </p>
        </div>
      ) : (
        <div
          className={`overflow-x-auto rounded-xl border border-border bg-card transition-opacity ${pending || lookingUp ? 'opacity-50' : ''}`}
          aria-busy={pending || lookingUp}
        >
          <table className="w-full text-left text-sm">
            <thead className="whitespace-nowrap border-b border-border text-muted">
              <tr>
                <th className="w-10 pl-4 pr-1 py-3">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    aria-label={t.tags.selectAll}
                    className="h-4 w-4 accent-gold"
                  />
                </th>
                <th className="w-16 px-3 py-3" aria-label="thumbnail" />
                <th className="px-4 py-3 font-medium">
                  {t.inventory.skuColumn}
                </th>
                <th className="px-4 py-3 font-medium">
                  {t.inventory.legacyCode}
                </th>
                <th className="px-4 py-3 font-medium">
                  {t.inventory.descriptionColumn}
                </th>
                <th className="px-4 py-3 font-medium">
                  {t.inventory.karatWeightColumn}
                </th>
                <th className="px-4 py-3 font-medium">
                  {t.inventory.categoryColumn}
                </th>
                <th className="px-4 py-3 font-medium">
                  {t.inventory.sourceColumn}
                </th>
                <th className="px-4 py-3 font-medium">
                  {t.inventory.statusColumn}
                </th>
                <th className="px-4 py-3 text-right font-medium">
                  {t.inventory.qtyAvailableColumn}
                </th>
                <th className="px-4 py-3 font-medium">
                  {t.inventory.priceColumn}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => {
                const badge = STATUS_BADGE[it.status]
                const price = it.sale_price ?? it.list_price
                return (
                  <tr
                    key={it.id}
                    className="cursor-pointer border-b border-border transition-colors last:border-0 hover:bg-background"
                    onClick={() => router.push(`/inventory/${it.id}`)}
                  >
                    <td className="pl-4 pr-1 py-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selected.has(it.id)}
                        onChange={() => toggleRow(it.id)}
                        aria-label={t.tags.selectRow.replace('{sku}', it.sku)}
                        className="h-4 w-4 accent-gold"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="relative h-10 w-10 overflow-hidden rounded-md border border-border bg-background">
                        {it.thumb_url ? (
                          <Image
                            src={it.thumb_url}
                            alt=""
                            fill
                            sizes="40px"
                            unoptimized
                            className="object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-muted">
                            <ImageIcon size={16} />
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-foreground">
                      {it.sku}
                      {!it.tag_printed_at && (it.status === 'available' || it.status === 'held') ? (
                        <span className="mt-1 flex w-fit items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 font-sans text-[10px] font-semibold text-warning">
                          <Tag size={10} weight="bold" />
                          {t.tags.needsTag}
                        </span>
                      ) : null}
                      {it.rfid_tagged && (it.pieces == null || it.pieces === 1) ? (
                        <span
                          title={t.tags.rfid.markTitle}
                          className="mt-1 flex w-fit items-center gap-1 rounded-full border border-blue/30 bg-blue/5 px-2 py-0.5 font-sans text-[10px] font-semibold text-blue"
                        >
                          <Broadcast size={10} weight="bold" />
                          {t.tags.rfid.mark}
                        </span>
                      ) : null}
                      {it.pieces != null && it.pieces > 1 ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            pushParams({ item: it.item_key, pieces: null })
                          }}
                          className="mt-1 flex w-fit items-center rounded-full border border-blue/30 bg-blue/5 px-2 py-0.5 font-sans text-[10px] font-semibold text-blue hover:bg-blue/10"
                        >
                          {t.inventory.piecesLink.replace('{n}', String(it.pieces))}
                        </button>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-foreground">
                      {it.legacy_code ?? '—'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                        {it.description}
                        {!isSolidMetal(it.coating) ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning"
                            title={t.inventory.coatingWarning}
                          >
                            <Warning size={10} weight="bold" />
                            {t.inventory.coatings[it.coating ?? 'none']}
                          </span>
                        ) : null}
                      </div>
                      {it.brand || it.model || it.serial_number || it.shelf_location ? (
                        <div className="text-xs text-muted">
                          {[it.brand, it.model, it.serial_number, it.shelf_location]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-foreground">
                      {karatWeight(it) ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-foreground">
                      {categoryLabel(it.category, t)}
                    </td>
                    <td className="px-4 py-3 text-foreground">
                      {inventorySourceLabel(it.source, t)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${badge.bg} ${badge.text}`}
                        >
                          {inventoryStatusLabel(it.status, t)}
                        </span>
                        {it.online ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full border border-info/30 bg-info/10 px-2 py-0.5 text-xs font-medium text-info"
                            title={t.inventory.onlineBadgeHelp}
                          >
                            <Storefront size={12} weight="bold" />
                            {t.inventory.onlineBadge}
                          </span>
                        ) : null}
                        {it.on_memo ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-xs font-medium text-foreground"
                            title={t.memo.badgeHelp}
                          >
                            <Handshake size={12} weight="bold" />
                            {t.memo.billTag}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono text-sm font-semibold ${
                        it.qty_available > 0 ? 'text-foreground' : 'text-muted'
                      }`}
                      title={t.inventory.qtyAvailableHelp}
                    >
                      {it.qty_available}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-foreground">
                      {price != null ? formatMoney(price) : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {items.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
          <span className="font-mono text-xs">
            {t.inventory.showing
              .replace('{first}', firstRow.toLocaleString('en-US'))
              .replace('{last}', (firstRow + items.length - 1).toLocaleString('en-US'))
              .replace('{total}', total.toLocaleString('en-US'))}
          </span>
          {pageCount > 1 ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || pending}
                onClick={() => pushParams({ page: page - 1 > 1 ? String(page - 1) : null })}
                className="rounded-md border border-border bg-card px-3 py-1.5 text-foreground hover:bg-background disabled:opacity-50"
              >
                {t.common.previous}
              </button>
              <span className="font-mono text-xs">
                {page} / {pageCount}
              </span>
              <button
                type="button"
                disabled={page >= pageCount || pending}
                onClick={() => pushParams({ page: String(page + 1) })}
                className="rounded-md border border-border bg-card px-3 py-1.5 text-foreground hover:bg-background disabled:opacity-50"
              >
                {t.common.next}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** "14K · 2.4 g" — whichever of the two the item has. */
function karatWeight(it: InventoryListRow): string | null {
  const grams = it.weight_grams == null ? null : Number(it.weight_grams)
  const parts = [
    it.karat,
    grams != null && isFinite(grams) ? `${grams} g` : null,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

function formatMoney(v: number | string): string {
  const n = typeof v === 'string' ? parseFloat(v) : v
  if (!isFinite(n)) return '—'
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
  })
}


