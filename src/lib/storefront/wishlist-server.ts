import 'server-only'

/**
 * The website's wishlist door (patches/0277): POST / DELETE
 * /api/storefront/v1/wishlist → storefront_wish_add / storefront_wish_remove.
 * The database matches the shopper to ONE customer (or keeps a waiting
 * website wish) — the answer never says which, so a website cannot use it to
 * find out whether someone is a customer of the shop.
 */

import { createAdminClient } from '@/lib/supabase/admin'
import type { StorefrontWishBody } from './validation'

export type WishApiOutcome = 'accepted' | 'removed' | 'off' | 'not_found' | 'invalid' | 'site_gone'

export async function addWebsiteWish(siteId: string, b: StorefrontWishBody): Promise<WishApiOutcome> {
  const { data, error } = await createAdminClient().rpc('storefront_wish_add', {
    p_site_id: siteId,
    p_sku: b.sku,
    p_email: b.email ?? (null as unknown as string), // SQL NULL: the database normalizes
    p_phone: b.phone ?? (null as unknown as string), // SQL NULL: the database normalizes
    p_name: b.name ?? (null as unknown as string), // SQL NULL: the database normalizes
    p_language: b.language ?? (null as unknown as string), // SQL NULL: the database normalizes
  })
  if (error) throw new Error(`storefront_wish_add: ${error.message}`)
  // wish / lead / exists are the same answer to the website.
  return data === 'wish' || data === 'lead' || data === 'exists' ? 'accepted' : (data as WishApiOutcome)
}

export async function removeWebsiteWish(siteId: string, b: StorefrontWishBody): Promise<WishApiOutcome> {
  const { data, error } = await createAdminClient().rpc('storefront_wish_remove', {
    p_site_id: siteId,
    p_sku: b.sku,
    p_email: b.email ?? (null as unknown as string), // SQL NULL: the database normalizes
    p_phone: b.phone ?? (null as unknown as string), // SQL NULL: the database normalizes
  })
  if (error) throw new Error(`storefront_wish_remove: ${error.message}`)
  // removed / none are the same answer to the website.
  return data === 'removed' || data === 'none' ? 'removed' : (data as WishApiOutcome)
}
