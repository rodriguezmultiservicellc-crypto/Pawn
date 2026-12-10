import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { INVENTORY_PHOTOS_BUCKET, inventoryPhotoPath, uploadToBucket } from '@/lib/supabase/storage'
import { MAX_PHOTO_BYTES } from '@/lib/validations/inventory'
import { copyableImageUrl } from './qgold-parse'

/**
 * A supplier item's pictures become the PIECE's own photos (Eddy,
 * 2026-12-09: "the pictures didn't get imported"). Only from the hosts
 * copyableImageUrl allows; each picture fetched once, checked (JPG / PNG /
 * WebP, under MAX_PHOTO_BYTES), then stored in the private inventory-photos
 * bucket at <tenant>/<piece>/<uuid> with an inventory_item_photos row — the
 * same place and shape as a photo uploaded on the piece's page. The first
 * becomes the main photo when the piece has none. Service role: the caller
 * has checked the permission and that the pieces are this store's.
 * A picture that fails is skipped (logged); the piece is never undone.
 */
export const SUPPLIER_PHOTOS_MAX = 6
const MIME = new Set(['image/jpeg', 'image/png', 'image/webp'])

type Picture = { body: Uint8Array; mime: string }

async function fetchPicture(url: string): Promise<Picture | null> {
  try {
    const res = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000) })
    if (!res.ok) return null
    const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!MIME.has(mime)) return null
    const len = Number(res.headers.get('content-length') ?? '0')
    if (len > MAX_PHOTO_BYTES) return null
    const body = new Uint8Array(await res.arrayBuffer())
    if (body.byteLength === 0 || body.byteLength > MAX_PHOTO_BYTES) return null
    return { body, mime }
  } catch (e) {
    console.error('[supplier-catalog] picture', e instanceof Error ? e.message : e)
    return null
  }
}

export async function copySupplierPictures(args: {
  tenantId: string
  userId: string
  itemIds: string[]
  urls: string[]
}): Promise<number> {
  const sources = [...new Set(args.urls.map((u) => copyableImageUrl(u)).filter((u): u is string => !!u))].slice(0, SUPPLIER_PHOTOS_MAX)
  if (sources.length === 0 || args.itemIds.length === 0) return 0
  const pictures = (await Promise.all(sources.map(fetchPicture))).filter((p): p is Picture => !!p)
  if (pictures.length === 0) return 0

  const admin = createAdminClient()
  let saved = 0
  for (const itemId of args.itemIds) {
    const { data: existing } = await admin
      .from('inventory_item_photos')
      .select('position')
      .eq('tenant_id', args.tenantId)
      .eq('item_id', itemId)
      .is('deleted_at', null)
      .order('position', { ascending: false })
      .limit(1)
    let position = (existing?.[0]?.position ?? -1) + 1
    let primary = !existing || existing.length === 0
    for (const p of pictures) {
      const path = inventoryPhotoPath({ tenantId: args.tenantId, itemId, mimeType: p.mime })
      try {
        await uploadToBucket({ bucket: INVENTORY_PHOTOS_BUCKET, path, body: p.body, contentType: p.mime })
      } catch (e) {
        console.error('[supplier-catalog] picture upload', e instanceof Error ? e.message : e)
        continue
      }
      const { error } = await admin.from('inventory_item_photos').insert({
        tenant_id: args.tenantId,
        item_id: itemId,
        storage_path: path,
        mime_type: p.mime,
        byte_size: p.body.byteLength,
        position,
        is_primary: primary,
        caption: null,
        created_by: args.userId,
      })
      if (error) {
        console.error('[supplier-catalog] picture row', error.message)
        await admin.storage.from(INVENTORY_PHOTOS_BUCKET).remove([path]).catch(() => {})
        continue
      }
      position++
      primary = false
      saved++
    }
  }
  return saved
}
