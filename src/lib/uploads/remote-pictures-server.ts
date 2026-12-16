import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { INVENTORY_PHOTOS_BUCKET, inventoryPhotoPath, uploadToBucket } from '@/lib/supabase/storage'
import { MAX_PHOTO_BYTES } from '@/lib/validations/inventory'
import { PICTURE_MIME, checkedPicture, type RemotePicture } from './remote-pictures'

export type { RemotePicture }

/**
 * Pictures from somewhere else become a PIECE's own photos — supplier
 * catalog items (rule 60) and products imported from a sales channel
 * (rule 73). Each source says EXACTLY which addresses it may fetch (`allow`)
 * and HOW (`fetchPicture`): a host fixed in code may use plain fetch
 * (`fetchFixedHostPicture`); an address the shop typed (a WooCommerce site)
 * goes through the guarded caller only. Never loosen a source's `allow`.
 *
 * Each picture is fetched ONCE, checked (JPG / PNG / WebP by its first bytes,
 * under MAX_PHOTO_BYTES), then stored for EVERY given piece in the private
 * inventory-photos bucket at <tenant>/<piece>/<uuid> with its own
 * inventory_item_photos row — the same place and shape as a photo uploaded
 * on the piece's page; each piece owns its rows. The first becomes the main
 * photo when the piece has none. Service role: the caller has checked the
 * permission and that the pieces are this store's. A picture that fails is
 * skipped (logged); the piece is never undone.
 */

/** Plain fetch — ONLY for a host fixed in code (never an address a shop typed). No redirects. */
export async function fetchFixedHostPicture(url: string, tag: string): Promise<RemotePicture | null> {
  try {
    const res = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15_000) })
    if (!res.ok) return null
    const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!PICTURE_MIME.has(mime)) return null
    const len = Number(res.headers.get('content-length') ?? '0')
    if (len > MAX_PHOTO_BYTES) return null
    return checkedPicture(new Uint8Array(await res.arrayBuffer()), mime)
  } catch (e) {
    console.error(`[${tag}] picture`, e instanceof Error ? e.message : e)
    return null
  }
}

const COPY_CONCURRENCY = 4

export type CopyPicturesResult = {
  /** Photo rows written (over every piece). */
  saved: number
  /** Addresses the source does not allow (not fetched). */
  refused: number
  /** Allowed, but could not be fetched or are not a picture we keep. */
  failed: number
}

export async function copyRemotePictures(args: {
  tenantId: string
  userId: string
  itemIds: readonly string[]
  urls: readonly string[]
  max: number
  allow: (url: string) => string | null
  fetchPicture: (url: string) => Promise<RemotePicture | null>
  tag: string
}): Promise<CopyPicturesResult> {
  const unique = [...new Set(args.urls)]
  const allowed = [...new Set(unique.map((u) => args.allow(u)).filter((u): u is string => !!u))].slice(0, args.max)
  const refused = unique.filter((u) => !args.allow(u)).length
  if (allowed.length === 0 || args.itemIds.length === 0) return { saved: 0, refused, failed: 0 }
  const fetched = await Promise.all(allowed.map((u) => args.fetchPicture(u)))
  const pictures = fetched.filter((p): p is RemotePicture => !!p)
  const failed = fetched.length - pictures.length
  if (pictures.length === 0) return { saved: 0, refused, failed }

  const admin = createAdminClient()
  let saved = 0
  // A few pieces at a time (an import may give one product many pieces); one piece's photos in order.
  const one = async (itemId: string) => {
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
        console.error(`[${args.tag}] picture upload`, e instanceof Error ? e.message : e)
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
        console.error(`[${args.tag}] picture row`, error.message)
        await admin.storage.from(INVENTORY_PHOTOS_BUCKET).remove([path]).catch(() => {})
        continue
      }
      position++
      primary = false
      saved++
    }
  }
  for (let i = 0; i < args.itemIds.length; i += COPY_CONCURRENCY) {
    await Promise.all(args.itemIds.slice(i, i + COPY_CONCURRENCY).map(one))
  }
  return { saved, refused, failed }
}
