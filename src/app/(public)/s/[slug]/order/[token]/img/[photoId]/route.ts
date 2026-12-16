/**
 * GET /s/{slug}/order/{token}/img/{photoId} — a photo of a piece ON this
 * order, for whoever holds the order's token (the key of its order page).
 * Eddy, 2026-12-16: his website's order page showed no photo once the piece
 * was sold, because the public route (/s/{slug}/img/{photoId}) shows only
 * pieces still in the catalog. That route stays as strict as it was; this one
 * answers only for a photo of a piece on THIS order of THIS shop — anything
 * else is 404. ?w=400|800|1600 like the public route (shared code:
 * src/lib/storefront/photo-serve-server.ts). Cached privately and briefly:
 * the address carries the order's token.
 */

import { fetchPublicTenant } from '@/lib/tenant-resolver'
import { orderPhotoStoragePath } from '@/lib/store/orders'
import { parsePhotoWidth } from '@/lib/storefront/photo-width'
import { photoNotFound, servePhoto } from '@/lib/storefront/photo-serve-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(
  req: Request,
  props: { params: Promise<{ slug: string; token: string; photoId: string }> },
): Promise<Response> {
  const { slug, token, photoId } = await props.params
  if (!UUID.test(photoId)) return photoNotFound()
  const width = parsePhotoWidth(new URL(req.url).searchParams.get('w'))
  // The same shop lookup as the order page itself.
  const tenant = await fetchPublicTenant(slug)
  if (!tenant) return photoNotFound()
  const storagePath = await orderPhotoStoragePath(tenant.id, token, photoId)
  if (!storagePath) return photoNotFound()
  return servePhoto({
    storagePath,
    width,
    cacheControl: 'private, max-age=600',
    logTag: '[order.img]',
  })
}
