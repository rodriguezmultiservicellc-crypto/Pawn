/** GET /s/<slug>/img/<photo>?w= — the sizes the photo route makes (contract section 3). Pure. */
export const PHOTO_WIDTHS = [400, 800, 1600] as const
export type PhotoWidth = (typeof PHOTO_WIDTHS)[number]

/** The width asked for, or null for the original (any other value is ignored). */
export function parsePhotoWidth(raw: string | null | undefined): PhotoWidth | null {
  const n = Number(raw)
  return (PHOTO_WIDTHS as readonly number[]).includes(n) && String(n) === raw ? (n as PhotoWidth) : null
}
