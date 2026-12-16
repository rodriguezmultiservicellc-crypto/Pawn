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
