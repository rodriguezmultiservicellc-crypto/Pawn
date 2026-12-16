import 'server-only'
import { copyRemotePictures, fetchFixedHostPicture } from '@/lib/uploads/remote-pictures-server'
import { copyableImageUrl } from './qgold-parse'

/**
 * A supplier item's pictures become the PIECE's own photos (Eddy,
 * 2026-12-09: "the pictures didn't get imported"). Only from the hosts
 * copyableImageUrl allows (a host fixed in code, so plain fetch); the copying
 * itself is the shared copyRemotePictures (src/lib/uploads/remote-pictures-server.ts):
 * same bucket / path / inventory_item_photos rows as an uploaded photo, the
 * first becomes the main photo when the piece has none. Service role: the
 * caller has checked the permission and that the pieces are this store's.
 * A picture that fails is skipped (logged); the piece is never undone.
 */
export const SUPPLIER_PHOTOS_MAX = 6

export async function copySupplierPictures(args: {
  tenantId: string
  userId: string
  itemIds: string[]
  urls: string[]
}): Promise<number> {
  const r = await copyRemotePictures({
    ...args,
    max: SUPPLIER_PHOTOS_MAX,
    allow: copyableImageUrl,
    fetchPicture: (u) => fetchFixedHostPicture(u, 'supplier-catalog'),
    tag: 'supplier-catalog',
  })
  return r.saved
}
