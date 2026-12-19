import { loadTrayOptions } from '@/lib/floor-plan/server'
import { redirect } from 'next/navigation'
import { getCtx } from '@/lib/supabase/ctx'
import {
  INVENTORY_PHOTOS_BUCKET,
  getSignedUrl,
} from '@/lib/supabase/storage'
import {
  computeMeltValue,
  meltMetalFromItem,
  purityFromItem,
} from '@/lib/spot-prices/melt'
import { isSolidMetal } from '@/lib/spot-prices/purity'
import { getLatestSpotPrice } from '@/lib/spot-prices/lookup'
import { GRAMS_PER_TROY_OZ, PURITY_MAP } from '@/lib/spot-prices/refresh'
import { loadInventoryTargetMargin } from '@/lib/inventory/pricing'
import { createAdminClient } from '@/lib/supabase/admin'
import { isEbayConnected } from '@/lib/ebay/auth'
import { FirearmSaleCard } from '@/components/ffl/FirearmPanels'
import {
  defaultCommissionPct,
  isConsignmentEnabled,
  loadConsignorOptions,
} from '@/lib/consignment/payables'
import InventoryDetail, {
  type InventoryMeltSummary,
  type InventoryPhotoItem,
  type InventoryStoneItem,
} from './content'
import type { EbayListingRow } from '@/types/database-aliases'
import { loadTagTemplates } from '@/lib/labels/load'
import { templateChoices } from '@/lib/labels/templates'
import { todayInTimezone } from '@/lib/jurisdictions/rules'
import { r4, toMoney } from '@/lib/money'
import { loadTenantRules } from '@/lib/jurisdictions/load'
import type { EbayPanelListing } from '@/components/ebay/InventoryEbayPanel'
import RfidTagControl from '@/components/rfid/RfidTagControl'
import { isRfidEnabled, loadActiveTags } from '@/lib/rfid/server'
import { ItemChannelListings } from '@/components/channels/ItemChannelListings'
import { loadChannelSummaries, loadItemListings } from '@/lib/channels/channels-server'
import { channelUsable } from '@/lib/channels/types'
import { loadCustomFieldLabels } from '@/lib/inventory/custom-fields-server'
import { loadItemMemos, loadMemoVendors } from '@/lib/inventory/memo-server'
import { shopToday } from '@/lib/inventory/receiving-server'
import { ItemMemoCard } from '@/components/inventory/MemoParts'
import { ItemSocialCard } from '@/components/social/ItemSocialCard'
import { loadItemSocial } from '@/lib/social/posts-server'
import type { ReactNode } from 'react'

type Params = Promise<{ id: string }>
type SearchParams = Promise<{ saved?: string }>

export default async function InventoryItemPage(props: {
  params: Params
  searchParams: SearchParams
}) {
  const { id } = await props.params
  const { saved } = await props.searchParams
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')

  const { data: item } = await ctx.supabase
    .from('inventory_items')
    .select(
      'id, tenant_id, sku, sku_number, description, category, brand, model, serial_number, metal, karat, weight_grams, weight_dwt, condition, coating, finish, jewelry_size, shelf_location, legacy_code, wholesale_price, cost_basis, list_price, sale_price, sold_at, source, source_vendor, acquired_at, acquired_cost, hold_until, location, status, notes, staff_memo, online_description, tags, tiktok_url, instagram_url, is_hidden_from_catalog, layaway_allowed, consignor_id, consignment_commission_pct, consignment_min_price, consignment_expires_on, import_source, is_firearm, spot_at_add_metal, spot_at_add_oz, spot_at_add_fetched_at, custom_fields, reserved_order_id, memo_id, created_at, updated_at',
    )
    .eq('id', id)
    .eq('tenant_id', ctx.tenantId)
    .is('deleted_at', null)
    .maybeSingle()

  if (!item) redirect('/inventory')

  const { data: photoRows } = await ctx.supabase
    .from('inventory_item_photos')
    .select(
      'id, storage_path, mime_type, byte_size, position, is_primary, caption, created_at',
    )
    .eq('item_id', id)
    .is('deleted_at', null)
    .order('is_primary', { ascending: false })
    .order('position', { ascending: true })

  const photos: InventoryPhotoItem[] = await Promise.all(
    (photoRows ?? []).map(async (p) => ({
      id: p.id,
      mime_type: p.mime_type,
      position: p.position,
      is_primary: p.is_primary,
      caption: p.caption,
      created_at: p.created_at,
      signed_url: await getSignedUrl({
        bucket: INVENTORY_PHOTOS_BUCKET,
        path: p.storage_path,
        ttlSeconds: 3600,
      }),
    })),
  )

  const { data: stoneRows } = await ctx.supabase
    .from('inventory_item_stones')
    .select(
      'id, count, stone_type, cut, carat, is_total_carat, color, clarity, certificate, certificate_lab, certificate_details, position, notes, created_at',
    )
    .eq('item_id', id)
    .is('deleted_at', null)
    .order('position', { ascending: true })

  const stones: InventoryStoneItem[] = (stoneRows ?? []).map((s) => ({
    id: s.id,
    count: s.count,
    stone_type: s.stone_type,
    cut: s.cut,
    carat:
      s.carat == null
        ? null
        : typeof s.carat === 'number'
        ? s.carat
        : Number(s.carat),
    is_total_carat: s.is_total_carat,
    color: s.color,
    clarity: s.clarity,
    certificate: s.certificate,
    certificate_lab: s.certificate_lab,
    certificate_details: s.certificate_details,
    position: s.position,
    notes: s.notes,
  }))

  // Compute the estimated melt value server-side so it's never stale
  // beyond the 5-minute spot-lookup cache. Returns null when the item
  // isn't a precious-metal item OR weight/karat is missing.
  // A coated piece (patches/0067) has no melt value — the panel is replaced
  // by the "not solid gold" notice in the detail view.
  const melt = isSolidMetal(item.coating)
    ? await resolveMelt({
        tenantId: item.tenant_id,
        metal: item.metal,
        karat: item.karat,
        weightGrams: item.weight_grams,
      })
    : null

  // ── eBay panel data ─────────────────────────────────────────────────────
  // Load tenant credentials + most-recent draft/active listing so the
  // detail page can render the eBay publishing panel inline.
  const admin = createAdminClient()

  const ebayConnected = await isEbayConnected(item.tenant_id)

  const { data: listingRow } = (await admin
    .from('ebay_listings')
    .select(
      'id, status, ebay_listing_id, ebay_offer_id, ebay_sku, title, condition_id, category_id, format, list_price, currency, quantity, description, marketing_message, photo_urls, view_count, watcher_count, last_synced_at, error_text',
    )
    .eq('tenant_id', item.tenant_id)
    .eq('inventory_item_id', id)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()) as { data: EbayListingRow | null }

  const ebayListing: EbayPanelListing | null = listingRow
    ? {
        id: listingRow.id,
        status: listingRow.status,
        ebay_listing_id: listingRow.ebay_listing_id,
        ebay_offer_id: listingRow.ebay_offer_id,
        ebay_sku: listingRow.ebay_sku,
        title: listingRow.title,
        condition_id: listingRow.condition_id,
        category_id: listingRow.category_id,
        format: listingRow.format,
        list_price:
          typeof listingRow.list_price === 'string'
            ? listingRow.list_price
            : String(listingRow.list_price ?? ''),
        currency: listingRow.currency,
        quantity: listingRow.quantity,
        description: listingRow.description,
        marketing_message: listingRow.marketing_message,
        photo_urls: listingRow.photo_urls ?? [],
        view_count: listingRow.view_count,
        watcher_count: listingRow.watcher_count,
        last_synced_at: listingRow.last_synced_at,
        error_text: listingRow.error_text,
      }
    : null

  // Consignment block on the edit form (patches/0054).
  const consignAdmin = createAdminClient()
  const consignmentEnabled = await isConsignmentEnabled(
    consignAdmin,
    item.tenant_id,
  )
  const [consignors, commissionPct] = consignmentEnabled
    ? await Promise.all([
        loadConsignorOptions(consignAdmin, item.tenant_id),
        defaultCommissionPct(consignAdmin, item.tenant_id),
      ])
    : [[], 0.2]
  const targetMarginPct = await loadInventoryTargetMargin(consignAdmin, item.tenant_id)

  // Imported pieces show where they came from and the day they landed —
  // the shop's day (tenants.timezone), computed here so server and browser
  // render the same string.
  const imported = item.import_source
    ? {
        source: item.import_source,
        date: todayInTimezone(
          (await loadTenantRules(ctx.supabase, item.tenant_id)).timezone,
          new Date(item.created_at),
        ),
      }
    : null

  // Used as a part on a repair ticket (patches/0130): name the ticket.
  let usedOnRepair: { id: string; ticket_number: string } | null = null
  if (item.status === 'used_in_repair') {
    const { data: part } = await ctx.supabase
      .from('repair_ticket_items')
      .select('ticket:repair_tickets(id, ticket_number)')
      .eq('inventory_item_id', item.id)
      .eq('tenant_id', item.tenant_id)
      .is('deleted_at', null)
      .limit(1)
      .maybeSingle()
    usedOnRepair = part?.ticket
      ? { id: part.ticket.id, ticket_number: part.ticket.ticket_number ?? '' }
      : null
  }

  // The piece's page on the shop's online store — only when the store really
  // shows it: public_catalog_items is the store's own allowlist (store on,
  // available, priced, not hidden, not held, not a firearm).
  const [{ data: storeTenant }, { data: onStore }] = await Promise.all([
    ctx.supabase.from('tenants').select('public_slug').eq('id', item.tenant_id).maybeSingle(),
    ctx.supabase
      .from('public_catalog_items')
      .select('sku')
      .eq('id', item.id)
      .eq('tenant_id', item.tenant_id)
      .maybeSingle(),
  ])
  // RFID (patches/0261): the linked tag is always shown; Link / Replace /
  // Remove only while the store has RFID on, for 'inventory.rfid_tags'.
  const [rfidOn, rfidTags] = await Promise.all([
    isRfidEnabled(item.tenant_id),
    loadActiveTags(item.tenant_id, { inventoryItemIds: [item.id] }),
  ])
  const rfidTag = rfidTags.get(item.id) ?? null
  const rfidCanEdit =
    rfidOn && ctx.can('inventory.rfid_tags') && item.status !== 'sold' && item.status !== 'scrapped'

  const storeUrl =
    storeTenant?.public_slug && onStore?.sku
      ? `/s/${storeTenant.public_slug}/catalog/${encodeURIComponent(onStore.sku)}`
      : null

  // Sales channels (patches/0275): shown when the shop has one or the piece has a listing.
  const [channelSummaries, itemListings] = await Promise.all([
    loadChannelSummaries(item.tenant_id),
    loadItemListings(item.tenant_id, item.id),
  ])
  const channelsNode =
    channelSummaries.some(channelUsable) || itemListings.length > 0 ? (
      <ItemChannelListings
        itemId={item.id}
        channels={channelSummaries}
        listings={itemListings}
        canPublish={ctx.can('integrations.channels')}
      />
    ) : null

  // Memo stock (patches/0325): the card only for 'inventory.memo'; it shows
  // the open memo and the earlier ones, or offers to put the piece on memo.
  let memoNode: ReactNode = null
  if (ctx.can('inventory.memo')) {
    const admin = createAdminClient()
    const [memos, memoVendors, memoToday] = await Promise.all([
      loadItemMemos(admin, item.tenant_id, item.id),
      loadMemoVendors(admin, item.tenant_id),
      shopToday(ctx, item.tenant_id),
    ])
    memoNode = (
      <ItemMemoCard
        itemId={item.id}
        sku={item.sku}
        costBasis={Number(item.cost_basis)}
        canMark={item.status === 'available' && !item.consignor_id && !item.reserved_order_id && !item.is_firearm}
        memos={memos}
        vendors={memoVendors}
        today={memoToday}
      />
    )
  }

  // Instagram (patches/0336): only with the key; the loader answers null when
  // the store's switch is off or no account is connected. A failed read shows
  // no card, never an error on the item page.
  const social = ctx.can('inventory.social_post')
    ? await loadItemSocial(item.tenant_id, item.id, ctx.can('inventory.social_manage')).catch(() => null)
    : null
  const socialNode = social ? <ItemSocialCard itemId={item.id} view={social} /> : null

  return (
    <InventoryDetail
      memo={memoNode}
      item={item}
      storeUrl={storeUrl}
      usedOnRepair={usedOnRepair}
      rfid={
        rfidTag || rfidCanEdit ? (
          <RfidTagControl target={{ inventoryItemId: item.id }} tag={rfidTag} canEdit={rfidCanEdit} />
        ) : null
      }
      channels={
        socialNode ? (
          <>
            {channelsNode}
            {socialNode}
          </>
        ) : (
          channelsNode
        )
      }
      firearm={item.is_firearm ? <FirearmSaleCard tenantId={item.tenant_id} itemId={item.id} /> : null}
      photos={photos}
      stones={stones}
      melt={melt}
      ebayConnected={ebayConnected}
      ebayListing={ebayListing}
      consignmentEnabled={consignmentEnabled}
      consignors={consignors}
      defaultCommissionPct={commissionPct}
      targetMarginPct={targetMarginPct}
      imported={imported}
      tagChoices={templateChoices(
        await loadTagTemplates(ctx.supabase, ctx.tenantId),
        'inventory',
      )}
      justSaved={saved === '1'}
      canDelete={ctx.can('inventory.delete')}
      customFieldLabels={await loadCustomFieldLabels(ctx.supabase, item.tenant_id)}
      trays={await loadTrayOptions(item.tenant_id)}
    />
  )
}

async function resolveMelt(args: {
  tenantId: string
  metal: string | null
  karat: number | string | null
  weightGrams: number | string | null
}): Promise<InventoryMeltSummary | null> {
  const metalType = meltMetalFromItem(args.metal as never)
  const purity = purityFromItem({
    metal: args.metal as never,
    karat: args.karat,
  })
  if (!metalType || !purity) return null

  const result = await computeMeltValue({
    metalType,
    purity,
    weightGrams: args.weightGrams,
    tenantId: args.tenantId,
  })
  if (!result) return null

  // Today's spot of the PURE metal (gold 24K, silver .999, platinum /
  // palladium pure): the top bucket of the feed, unscaled — the same basis
  // as "spot when added" (patches/0285). Eddy, 2026-12-17.
  const top = PURITY_MAP[metalType as keyof typeof PURITY_MAP]?.[0] ?? null
  const topRow = top ? await getLatestSpotPrice({ metalType, purity: top.purity }) : null
  const pureOz = topRow && top ? r4(toMoney(topRow.price_per_troy_oz) / top.multiplier) : null

  return {
    value: result.value,
    // Full melt = spot × weight at 100%, before the shop's pay rate.
    full_value: r4(result.spotPerGram * toMoney(args.weightGrams)),
    effective_per_gram: result.effectivePerGram,
    spot_per_gram: result.spotPerGram,
    multiplier: result.multiplier,
    source: result.source,
    fetched_at: result.fetchedAt,
    purity,
    pure: pureOz != null && top && topRow
      ? { purity: top.purity, per_oz: pureOz, per_gram: r4(pureOz / GRAMS_PER_TROY_OZ), fetched_at: topRow.fetched_at }
      : null,
  }
}
