import 'server-only'

/**
 * Website wishes waiting for staff (patches/0277): read with the service role
 * AFTER the caller checked the Sales CRM switch + 'clienteling.use' (the
 * table has RLS on and NO policy). A failed read throws — the page shows an
 * error, never an empty list (rule 53).
 */

import { createAdminClient } from '@/lib/supabase/admin'
import { WAITING_SHOWN } from './website-wishes'

export type WaitingWish = {
  id: string
  name: string | null
  email: string | null
  phone: string | null
  language: string | null
  sku: string
  description: string
  price: number | null
  inventoryItemId: string | null
  siteName: string | null
  /** Sent from Sol's own online store (/s/<slug>, patches/0279), not a website. */
  fromStore: boolean
  firstHeart: string
  lastHeart: string
}

export async function loadWaitingWishes(tenantId: string): Promise<{ rows: WaitingWish[]; total: number }> {
  const admin = createAdminClient()
  const { data, error, count } = await admin
    .from('storefront_wish_leads')
    .select('id, name, email, phone, language, sku, description, price_when_added, inventory_item_id, site_id, created_at, last_hearted_at', { count: 'exact' })
    .eq('tenant_id', tenantId)
    .eq('status', 'open')
    .order('last_hearted_at', { ascending: false })
    .limit(WAITING_SHOWN)
  if (error) throw new Error(`website wishes: ${error.message}`)
  const siteIds = [...new Set((data ?? []).map((r) => r.site_id).filter((x): x is string => !!x))]
  const sites = new Map<string, string>()
  if (siteIds.length > 0) {
    const { data: s, error: sErr } = await admin.from('storefront_sites').select('id, name').eq('tenant_id', tenantId).in('id', siteIds)
    if (sErr) throw new Error(`website wishes: sites (${sErr.message})`)
    for (const x of s ?? []) sites.set(x.id, x.name)
  }
  return {
    total: count ?? 0,
    rows: (data ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      language: r.language,
      sku: r.sku,
      description: r.description,
      price: r.price_when_added == null ? null : Number(r.price_when_added),
      inventoryItemId: r.inventory_item_id,
      siteName: r.site_id ? sites.get(r.site_id) ?? null : null,
      fromStore: r.site_id == null,
      firstHeart: r.created_at,
      lastHeart: r.last_hearted_at,
    })),
  }
}

/** How many are waiting — for the Sales CRM menu / My day. Never throws: null when unknown. */
export async function countWaitingWishes(tenantId: string): Promise<number | null> {
  const { count, error } = await createAdminClient()
    .from('storefront_wish_leads')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('status', 'open')
  return error ? null : count ?? 0
}

export type NewHeart = {
  wishId: string
  customerId: string
  customerName: string
  description: string
  /** Sol's own online store (no website id), else the shop's website. */
  fromStore: boolean
  at: string
}

/** Most hearts listed in the banner; the rest are counted. */
export const NEW_HEARTS_SHOWN = 3

/**
 * Pieces a CUSTOMER saved on the website / online store since this person
 * last pressed "Got it" here (patches/0281; Eddy, 2026-12-16: "notify me right
 * away"). Wishes staff put on a customer from Website wishes are left out
 * (the lead carries their id) — the person who did it already knows. Service
 * role AFTER the caller checked the switch + 'clienteling.use'. Never throws:
 * null when anything could not be read (the banner just does not show).
 */
export async function loadNewHearts(
  tenantId: string,
  userId: string,
): Promise<{ total: number; rows: NewHeart[] } | null> {
  const admin = createAdminClient()
  const { data: me, error: meErr } = await admin
    .from('user_tenants')
    .select('website_wishes_seen_at')
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
    .maybeSingle()
  // An HQ chain admin has no row at the branch: nothing to compare against.
  if (meErr || !me) return null
  const { data: wishes, error } = await admin
    .from('customer_wishlist_items')
    .select('id, customer_id, description, storefront_site_id, created_at')
    .eq('tenant_id', tenantId)
    .in('source', ['website', 'store'])
    .is('removed_at', null)
    .gt('created_at', me.website_wishes_seen_at)
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) return null
  if (!wishes || wishes.length === 0) return { total: 0, rows: [] }
  const ids = wishes.map((w) => w.id)
  const { data: fromLeads, error: lErr } = await admin
    .from('storefront_wish_leads')
    .select('wish_id')
    .eq('tenant_id', tenantId)
    .in('wish_id', ids)
  if (lErr) return null
  const linkedByStaff = new Set((fromLeads ?? []).map((l) => l.wish_id))
  const fresh = wishes.filter((w) => !linkedByStaff.has(w.id))
  if (fresh.length === 0) return { total: 0, rows: [] }
  const shown = fresh.slice(0, NEW_HEARTS_SHOWN)
  const { data: people, error: cErr } = await admin
    .from('customers')
    .select('id, first_name, last_name')
    .eq('tenant_id', tenantId)
    .in('id', [...new Set(shown.map((w) => w.customer_id))])
  if (cErr) return null
  const names = new Map((people ?? []).map((c) => [c.id, [c.first_name, c.last_name].filter(Boolean).join(' ')]))
  return {
    total: fresh.length,
    rows: shown.map((w) => ({
      wishId: w.id,
      customerId: w.customer_id,
      customerName: names.get(w.customer_id) || '—',
      description: w.description,
      fromStore: w.storefront_site_id == null,
      at: w.created_at,
    })),
  }
}

/** "Got it": everything up to now is seen, for this person at this store. */
export async function markHeartsSeen(tenantId: string, userId: string): Promise<boolean> {
  const { error } = await createAdminClient()
    .from('user_tenants')
    .update({ website_wishes_seen_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('user_id', userId)
  if (error) console.error('[website-wishes] seen', error.message)
  return !error
}

export type SavedHeart = {
  wishId: string
  customerId: string
  customerName: string
  sku: string | null
  inventoryItemId: string | null
  description: string
  price: number | null
  /** Sol's own online store (no website id), else the shop's website. */
  fromStore: boolean
  siteName: string | null
  at: string
  status: 'open' | 'got' | 'removed'
  /** Put on the customer by staff from the waiting list (else matched by itself). */
  byStaff: boolean
}

/** How many of the newest hearts on customers the page lists. */
export const SAVED_SHOWN = 100

/**
 * Website wishes — "Saved by customers" (Eddy, 2026-12-16: "it should stay in
 * the CRM"): every piece saved on the website / online store that is on a
 * customer's wish list, newest first, whatever happened to it since. Service
 * role AFTER the caller's switch + 'clienteling.use' check. A failed read
 * throws (the page says so, never an empty list — rule 53).
 */
export async function loadSavedHearts(tenantId: string): Promise<{ rows: SavedHeart[]; total: number }> {
  const admin = createAdminClient()
  const { data, error, count } = await admin
    .from('customer_wishlist_items')
    .select('id, customer_id, inventory_item_id, description, price_when_added, storefront_site_id, created_at, removed_at, fulfilled_at', { count: 'exact' })
    .eq('tenant_id', tenantId)
    .in('source', ['website', 'store'])
    .order('created_at', { ascending: false })
    .limit(SAVED_SHOWN)
  if (error) throw new Error(`saved hearts: ${error.message}`)
  const wishes = data ?? []
  if (wishes.length === 0) return { rows: [], total: 0 }
  const ids = wishes.map((w) => w.id)
  const customerIds = [...new Set(wishes.map((w) => w.customer_id))]
  const itemIds = [...new Set(wishes.map((w) => w.inventory_item_id).filter((x): x is string => !!x))]
  const siteIds = [...new Set(wishes.map((w) => w.storefront_site_id).filter((x): x is string => !!x))]
  const [people, items, sites, leads] = await Promise.all([
    admin.from('customers').select('id, first_name, last_name').eq('tenant_id', tenantId).in('id', customerIds),
    itemIds.length
      ? admin.from('inventory_items').select('id, sku').eq('tenant_id', tenantId).in('id', itemIds)
      : Promise.resolve({ data: [] as Array<{ id: string; sku: string | null }>, error: null }),
    siteIds.length
      ? admin.from('storefront_sites').select('id, name').eq('tenant_id', tenantId).in('id', siteIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }>, error: null }),
    admin.from('storefront_wish_leads').select('wish_id').eq('tenant_id', tenantId).in('wish_id', ids),
  ])
  for (const r of [people, items, sites, leads]) {
    if (r.error) throw new Error(`saved hearts: ${r.error.message}`)
  }
  const names = new Map((people.data ?? []).map((c) => [c.id, [c.first_name, c.last_name].filter(Boolean).join(' ')]))
  const skus = new Map((items.data ?? []).map((i) => [i.id, i.sku]))
  const siteNames = new Map((sites.data ?? []).map((s) => [s.id, s.name]))
  const byStaff = new Set((leads.data ?? []).map((l) => l.wish_id))
  return {
    total: count ?? wishes.length,
    rows: wishes.map((w) => ({
      wishId: w.id,
      customerId: w.customer_id,
      customerName: names.get(w.customer_id) || '—',
      sku: w.inventory_item_id ? skus.get(w.inventory_item_id) ?? null : null,
      inventoryItemId: w.inventory_item_id,
      description: w.description,
      price: w.price_when_added == null ? null : Number(w.price_when_added),
      fromStore: w.storefront_site_id == null,
      siteName: w.storefront_site_id ? siteNames.get(w.storefront_site_id) ?? null : null,
      at: w.created_at,
      status: w.fulfilled_at ? 'got' : w.removed_at ? 'removed' : 'open',
      byStaff: byStaff.has(w.id),
    })),
  }
}
