/**
 * GET /s/{slug}/img/{photoId} — one catalog photo at an address that never
 * expires (PLAN-2026-11-13 Phase 4).
 *
 * Feeds, share previews and product data fetch images days after the page
 * was rendered, long after a signed URL has expired. This route checks the
 * photo belongs to a piece in THIS shop's public catalog, then streams the
 * bytes. The bucket stays private: a photo of a piece that is sold, hidden
 * or unpublished answers 404, and storage itself is never exposed.
 * ?w=400|800|1600 returns a JPEG that size (never larger than the original).
 * The photos of the pieces ON an order stay visible to whoever holds that
 * order's token at /s/{slug}/order/{token}/img/{photoId} — a separate route;
 * this one never loosens.
 */

import { createClient } from '@/lib/supabase/server'
import { fetchPublicTenant } from '@/lib/tenant-resolver'
import { parsePhotoWidth } from '@/lib/storefront/photo-width'
import { photoNotFound, servePhoto } from '@/lib/storefront/photo-serve-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(req: Request, props: { params: Promise<{ slug: string; photoId: string }> }): Promise<Response> {
  const { slug, photoId: rawId } = await props.params
  // "<id>.jpg" is the same photo: WooCommerce names a downloaded image after
  // the end of its address and refuses one with no extension (rule 73, C3).
  // It always asks with ?w=, which serves a JPEG. Access is unchanged.
  const photoId = rawId.replace(/\.jpe?g$/i, '')
  if (!UUID.test(photoId)) return photoNotFound()
  // ?w=400|800|1600 (Storefront API): a smaller JPEG; any other value = the original.
  const width = parsePhotoWidth(new URL(req.url).searchParams.get('w'))
  const tenant = await fetchPublicTenant(slug)
  if (!tenant?.public_catalog_enabled || !tenant.has_retail) return photoNotFound()

  const supabase = await createClient()
  const { data: photo } = await supabase
    .from('public_catalog_photos')
    .select('item_id, storage_path')
    .eq('id', photoId)
    .maybeSingle()
  if (!photo?.item_id || !photo.storage_path) return photoNotFound()

  // The photo view is shop-agnostic; make sure the piece is this shop's.
  const { data: item } = await supabase
    .from('public_catalog_items')
    .select('id')
    .eq('id', photo.item_id)
    .eq('tenant_id', tenant.id)
    .maybeSingle()
  if (!item) return photoNotFound()

  return servePhoto({
    storagePath: photo.storage_path,
    width,
    // Edge-cached for a day; a sold piece's photo stops resolving after that.
    cacheControl: 'public, max-age=3600, s-maxage=86400',
    logTag: '[store.img]',
  })
}
