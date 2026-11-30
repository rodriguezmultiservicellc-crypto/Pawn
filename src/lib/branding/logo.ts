/**
 * The shop's logo (patches/0150) — pure helpers shared by the upload, the
 * public route and every printed document.
 *
 * PNG or JPEG only: the PDF renderer (@react-pdf) draws those two and
 * nothing else, and a receipt printer prints them fine. At most 1 MB (the
 * bucket refuses more).
 */

export const LOGO_BUCKET = 'brand-assets'
export const LOGO_MAX_BYTES = 1024 * 1024

export type LogoType = { mime: 'image/png' | 'image/jpeg'; ext: 'png' | 'jpg' }

/** What the file really is, from its first bytes (never trust the name). */
export function sniffLogoType(bytes: Uint8Array): LogoType | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return { mime: 'image/png', ext: 'png' }
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' }
  }
  return null
}

/** Where a shop's logo lives in the bucket. */
export function logoPath(tenantId: string, id: string, type: LogoType): string {
  return `${tenantId}/logo-${id}.${type.ext}`
}

/** The public address of a shop's logo (the route serves that shop's file). */
export function logoPublicUrl(tenantId: string, version: number | string): string {
  return `/api/shop-logo/${tenantId}?v=${version}`
}

/** The bytes as a data URI, for a PDF or a printed page. */
export function logoDataUri(bytes: Uint8Array, type: LogoType): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return `data:${type.mime};base64,${btoa(bin)}`
}

/** The logo for a printed HTML page, or nothing. `src` is a data URI. */
export function logoImgHtml(src: string | null | undefined, className = 'logo'): string {
  if (!src || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(src)) return ''
  return `<img class="${className}" src="${src}" alt="">`
}
