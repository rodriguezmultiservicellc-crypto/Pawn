import { redirect } from 'next/navigation'
import { countPastDueMemos } from '@/lib/inventory/memo-server'
import { createAdminClient } from '@/lib/supabase/admin'
import { shopToday } from '@/lib/inventory/receiving-server'
import { MemoPastDueBanner } from '@/components/inventory/MemoParts'
import { getCtx } from '@/lib/supabase/ctx'
import { loadChannelSummaries } from '@/lib/channels/channels-server'
import {
  INVENTORY_PHOTOS_BUCKET,
  getSignedUrls,
} from '@/lib/supabase/storage'
import InventoryContent, {
  type InventoryCoatingFilter,
  type InventoryConditionFilter,
  type InventoryListRow,
} from './content'
import type {
  InventoryCategory,
  InventorySource,
  InventoryStatus,
} from '@/types/database-aliases'
import { loadTagTemplates } from '@/lib/labels/load'
import { templateChoices } from '@/lib/labels/templates'
import {
  INVENTORY_PAGE_SIZE,
  inventorySearchFilters,
  inventoryWordSpecs,
} from '@/lib/inventory/search'
import { allRows, chunks } from '@/lib/reports/all-rows'
import { isRfidEnabled } from '@/lib/rfid/server'

const LIST_COLUMNS =
  'id, sku, sku_number, description, category, brand, model, serial_number, source, status, list_price, sale_price, created_at, coating, condition, legacy_code, shelf_location, tag_printed_at, karat, weight_grams, same_item_key, rfid_tagged, memo_id'

type SearchParams = Promise<{
  q?: string
  memo?: string
  status?: string
  source?: string
  category?: string
  condition?: string
  coating?: string
  tag?: string
  /** 'needed' = stock with no RFID tag (patches/0261). */
  rfid?: string
  /** '1' = only what the online store shows (patches/0240). */
  online?: string
  page?: string
  /** '1' = one row per piece instead of one per item. */
  pieces?: string
  /** One item's pieces (its same_item_key, patches/0223). */
  item?: string
}>

export default async function InventoryPage(props: {
  searchParams: SearchParams
}) {
  const ctx = await getCtx()
  if (!ctx) redirect('/login')
  if (!ctx.tenantId) redirect('/no-tenant')
  const tenantId = ctx.tenantId

  const params = await props.searchParams
  const q = (params.q ?? '').trim()
  const statusFilter = (params.status ?? '') as InventoryStatus | ''
  const sourceFilter = (params.source ?? '') as InventorySource | ''
  const categoryFilter = (params.category ?? '') as InventoryCategory | ''
  const conditionFilter = (params.condition ?? '') as InventoryConditionFilter
  const coatingFilter = (params.coating ?? '') as InventoryCoatingFilter
  // 'needed' = sellable stock that has never had a tag printed (patches/0074).
  const needsTag = params.tag === 'needed'
  const onlineOnly = params.online === '1'
  // Memo stock (patches/0325): only pieces on memo from a vendor; a filter of pieces, never grouped.
  const canMemo = ctx.can('inventory.memo')
  const memoOnly = canMemo && params.memo === '1'
  // RFID (patches/0261): the filter and the mark only while the store has it on.
  const rfidOn = await isRfidEnabled(tenantId)
  const needsRfid = rfidOn && params.rfid === 'needed'
  const page = Math.max(1, Math.floor(Number(params.page)) || 1)
  const from = (page - 1) * INVENTORY_PAGE_SIZE
  // One row per ITEM (Eddy, 2026-12-10: "not one per piece") unless the clerk
  // asks for every piece, or opens one item's pieces.
  const itemKey = (params.item ?? '').slice(0, 600)
  // A tag goes on a piece: "Needs RFID tag" always lists pieces.
  const everyPiece = params.pieces === '1' || itemKey !== '' || needsRfid || memoOnly

  // One page at a time, with the total for the pager.
  let query = ctx.supabase
    .from('inventory_items')
    .select(LIST_COLUMNS, { count: 'exact' })
    .eq('tenant_id', tenantId)
    .is('deleted_at', null)
    .order('sku_number', { ascending: false })
    .range(from, from + INVENTORY_PAGE_SIZE - 1)

  if (itemKey) query = query.eq('same_item_key', itemKey)
  if (statusFilter) query = query.eq('status', statusFilter)
  if (sourceFilter) query = query.eq('source', sourceFilter)
  if (categoryFilter) query = query.eq('category', categoryFilter)
  if (conditionFilter) query = query.eq('condition', conditionFilter)
  // 'coated' = anything that is not solid metal (patches/0067).
  if (coatingFilter === 'coated') query = query.neq('coating', 'none')
  else if (coatingFilter) query = query.eq('coating', coatingFilter)

  if (needsTag) {
    query = query.is('tag_printed_at', null).in('status', ['available', 'held'])
  }
  // rfid_tagged: computed field (patches/0261) — the piece has an active tag.
  if (needsRfid) {
    query = query.eq('rfid_tagged', false).in('status', ['available', 'held'])
  }
  // on_online_store = the piece is in public_catalog_items (patches/0240).
  if (onlineOnly) query = query.eq('on_online_store', true)
  if (memoOnly) query = query.not('memo_id', 'is', null)

  // Every word must match somewhere (src/lib/inventory/search.ts).
  for (const filter of inventorySearchFilters(q)) query = query.or(filter)

  // The list, the import role and the tag templates don't depend on each
  // other: fetch them together.
  // Grouped: the database groups the matching pieces by item and returns the
  // page's newest piece of each (inventory_list_groups, patches/0223).
  const loadGrouped = async () => {
    const { data: groups, error } = await ctx.supabase.rpc('inventory_list_groups', {
      p_tenant: tenantId,
      p_words: inventoryWordSpecs(q),
      p_status: statusFilter,
      p_source: sourceFilter,
      p_category: categoryFilter,
      p_condition: conditionFilter,
      p_coating: coatingFilter,
      p_needs_tag: needsTag,
      p_online: onlineOnly,
      p_limit: INVENTORY_PAGE_SIZE,
      p_offset: from,
    })
    if (error) throw new Error(`inventory_list_groups: ${error.message}`)
    const heads = groups ?? []
    if (heads.length === 0) return { data: [], count: 0, pieces: new Map<string, number>() }
    const { data, error: rErr } = await ctx.supabase
      .from('inventory_items')
      .select(LIST_COLUMNS)
      .eq('tenant_id', tenantId)
      .in('id', heads.map((h) => h.head_id))
    if (rErr) throw new Error(`inventory_list_heads: ${rErr.message}`)
    const byId = new Map((data ?? []).map((r) => [r.id, r]))
    return {
      data: heads.map((h) => byId.get(h.head_id)).filter((r): r is NonNullable<typeof r> => !!r),
      count: Number(heads[0].total_groups),
      pieces: new Map(heads.map((h) => [h.head_id, h.pieces])),
    }
  }
  const [listed, tagTemplates, { data: anyOnline }] = await Promise.all([
    everyPiece
      ? query.then((r) => {
          if (r.error) throw new Error(`inventory_list: ${r.error.message}`)
          return { data: r.data ?? [], count: r.count ?? 0, pieces: null }
        })
      : loadGrouped(),
    loadTagTemplates(ctx.supabase, tenantId),
    // The Online filter is offered only where the store has something online.
    ctx.supabase.from('public_catalog_items').select('id').eq('tenant_id', tenantId).limit(1),
  ])
  const itemRows = listed.data
  const count = listed.count

  // Thumbnails: the page's photos in one query, signed in one request.
  const thumbsByItem = new Map<string, string>()
  if (itemRows.length > 0) {
    const { data: photos } = await ctx.supabase
      .from('inventory_item_photos')
      .select('item_id, storage_path, is_primary, position')
      .in('item_id', itemRows.map((r) => r.id))
      .is('deleted_at', null)
      .order('is_primary', { ascending: false })
      .order('position', { ascending: true })

    // The first photo per item: primary first, else the lowest position.
    const pathByItem = new Map<string, string>()
    for (const p of photos ?? []) {
      if (!pathByItem.has(p.item_id)) pathByItem.set(p.item_id, p.storage_path)
    }
    const urls = await getSignedUrls({
      bucket: INVENTORY_PHOTOS_BUCKET,
      paths: [...new Set(pathByItem.values())],
      ttlSeconds: 3600,
    })
    for (const [itemId, path] of pathByItem) {
      const url = urls.get(path)
      if (url) thumbsByItem.set(itemId, url)
    }
  }

  // Qty available: the shop's available pieces of the same item as each row
  // (inventory_items.same_item_key — brand + model, else description; 0223).
  const availableByKey = new Map<string, number>()
  const keyOfAvailable = new Map<string, string>()
  // The keys go as an ARRAY (inventory_available_by_item_keys, patches/0250,
  // SECURITY INVOKER: the person's own RLS) — never through `.in()`, which
  // does not escape the " or \ that keys hold.
  for (const part of chunks([...new Set(itemRows.map((r) => r.same_item_key ?? ''))], 200)) {
    const got = await allRows<{ id: string; same_item_key: string }>('inventory_qty_available', (lo, hi) =>
      ctx.supabase
        .rpc('inventory_available_by_item_keys', { p_tenant: tenantId, p_keys: part })
        .select('id, same_item_key')
        .order('id')
        .range(lo, hi),
    )
    for (const r of got) {
      availableByKey.set(r.same_item_key, (availableByKey.get(r.same_item_key) ?? 0) + 1)
      keyOfAvailable.set(r.id, r.same_item_key)
    }
  }

  // On the online store: public_catalog_items is the store's own allowlist
  // (store on, available, priced, not hidden, not held, not a firearm), so
  // the list asks it and never repeats its rule. A row per piece = that
  // piece; a row per item = any available piece of the item. A failed read
  // shows no badge.
  const onlineIds = new Set<string>()
  const askOnline = everyPiece
    ? itemRows.filter((r) => r.status === 'available').map((r) => r.id)
    : [...new Set([...keyOfAvailable.keys(), ...itemRows.map((r) => r.id)])]
  await Promise.all(
    chunks(askOnline, 100).map(async (part) => {
      const { data } = await ctx.supabase
        .from('public_catalog_items')
        .select('id')
        .eq('tenant_id', tenantId)
        .in('id', part)
      for (const r of data ?? []) if (r.id) onlineIds.add(r.id)
    }),
  )
  const onlineKeys = new Set<string>()
  for (const id of onlineIds) {
    const key = keyOfAvailable.get(id)
    if (key) onlineKeys.add(key)
  }

  const rows: InventoryListRow[] = itemRows.map((r) => ({
    id: r.id,
    sku: r.sku,
    description: r.description,
    category: r.category,
    brand: r.brand,
    model: r.model,
    serial_number: r.serial_number,
    source: r.source,
    status: r.status,
    list_price: r.list_price,
    sale_price: r.sale_price,
    created_at: r.created_at,
    thumb_url: thumbsByItem.get(r.id) ?? null,
    coating: r.coating,
    condition: r.condition,
    legacy_code: r.legacy_code,
    shelf_location: r.shelf_location,
    tag_printed_at: r.tag_printed_at,
    karat: r.karat,
    weight_grams: r.weight_grams,
    qty_available: availableByKey.get(r.same_item_key ?? '') ?? 0,
    item_key: r.same_item_key ?? '',
    pieces: listed.pieces?.get(r.id) ?? null,
    online: onlineIds.has(r.id) || (!everyPiece && onlineKeys.has(r.same_item_key ?? '')),
    rfid_tagged: rfidOn && r.rfid_tagged === true,
    on_memo: r.memo_id != null,
  }))

  // Instagram posts (patches/0336): the link shows only where the store has
  // social posting on. A failed read shows no link.
  const mayPost = ctx.can('inventory.social_post') || ctx.can('inventory.social_manage')
  const socialPosts = mayPost
    ? !!(await createAdminClient().from('tenants').select('has_social_posting').eq('id', tenantId).maybeSingle()).data?.has_social_posting
    : false

  // Memo pieces past their return-by date (patches/0325): a reminder, never an action.
  const memoPastDue = ctx.can('inventory.memo')
    ? await countPastDueMemos(createAdminClient(), tenantId, await shopToday(ctx, tenantId))
    : null

  const content = (
    <InventoryContent
      items={rows}
      total={count}
      grouped={!everyPiece}
      itemKey={itemKey}
      page={page}
      pageSize={INVENTORY_PAGE_SIZE}
      query={q}
      statusFilter={statusFilter}
      sourceFilter={sourceFilter}
      categoryFilter={categoryFilter}
      conditionFilter={conditionFilter}
      coatingFilter={coatingFilter}
      needsTag={needsTag}
      needsRfid={needsRfid}
      rfidOn={rfidOn}
      canTagRfid={ctx.can('inventory.rfid_tags')}
      onlineOnly={onlineOnly}
      memoOnly={memoOnly}
      canMemo={canMemo}
      showOnlineFilter={onlineOnly || (anyOnline ?? []).length > 0}
      tagChoices={templateChoices(tagTemplates, 'inventory')}
      canSeeDeleted={ctx.can('inventory.delete')}
      socialPosts={socialPosts}
      channels={ctx.can('integrations.channels') ? await loadChannelSummaries(ctx.tenantId) : null}
    />
  )
  if (!memoPastDue) return content
  return (
    <div className="space-y-4">
      <MemoPastDueBanner count={memoPastDue} />
      {content}
    </div>
  )
}
