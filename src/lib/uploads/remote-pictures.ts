/**
 * The checks a picture fetched from elsewhere must pass before it becomes a
 * piece's photo (remote-pictures-server.ts). Pure.
 */

import { MAX_PHOTO_BYTES } from '@/lib/validations/inventory'

export type RemotePicture = { body: Uint8Array; mime: string }

/** The picture's real type from its first bytes (null = not JPG / PNG / WebP). */
export function sniffPictureType(b: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return 'image/png'
  }
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return 'image/webp'
  }
  return null
}

export const PICTURE_MIME: ReadonlySet<string> = new Set(['image/jpeg', 'image/png', 'image/webp'])

/** The bytes a source fetched, checked: a stated type we take, a real picture of that kind, a size we keep. */
export function checkedPicture(body: Uint8Array, statedType: string): RemotePicture | null {
  if (body.byteLength === 0 || body.byteLength > MAX_PHOTO_BYTES) return null
  if (!PICTURE_MIME.has(statedType)) return null
  const real = sniffPictureType(body)
  return real ? { body, mime: real } : null
}
