import 'server-only'

/**
 * Hearts on Sol's own online store (/s/<slug>, patches/0279). The store page
 * shows the heart only where the shop's Sales CRM is on; the action hashes
 * the visitor's address (SHA-256, never stored as is) for the hourly limit
 * that public_store_wish_add() enforces.
 */

import { createHash } from 'node:crypto'
import { headers } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'

/** The shop keeps website / store hearts (its Sales CRM is on). A failed read = no heart. */
export async function storeWishlistOn(tenantId: string): Promise<boolean> {
  const { data, error } = await createAdminClient().from('tenants').select('has_clienteling').eq('id', tenantId).maybeSingle()
  if (error) return false
  return data?.has_clienteling === true
}

/** SHA-256 of the visitor's address (the first X-Forwarded-For hop on Vercel). */
export async function visitorHash(): Promise<string> {
  const h = await headers()
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || 'unknown'
  return createHash('sha256').update(`sol-store-heart:${ip}`).digest('hex')
}
