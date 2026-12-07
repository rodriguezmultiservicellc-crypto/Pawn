/**
 * The picture the shop's card reader shows while idle (Stripe "splash
 * screen"; Eddy, 2026-12-07). Pure sizes + math, and the browser step that
 * fits the owner's picture: NEVER cropped — scaled to fit the reader's
 * portrait screen, the edges padded with the picture's top-left colour
 * (transparent → white), saved as JPG under Stripe's 2 MB.
 */

/** The readers we send a picture for, and the screen each one has (Stripe). */
export const READER_SCREENS = [
  { device: 'bbpos_wisepos_e', width: 720, height: 1280 },
  { device: 'stripe_s700', width: 1080, height: 1920 },
] as const
export type ReaderScreenDevice = (typeof READER_SCREENS)[number]['device']

/** Kept under Stripe's 2 MB with room for the two files in one request (4 MB cap). */
export const READER_SCREEN_TARGET_BYTES = 1_800_000

/** Where the picture lands on the screen: scaled to fit, centred, whole pixels. */
export function fitContain(srcW: number, srcH: number, boxW: number, boxH: number): { x: number; y: number; w: number; h: number } {
  if (!(srcW > 0) || !(srcH > 0)) return { x: 0, y: 0, w: boxW, h: boxH }
  const scale = Math.min(boxW / srcW, boxH / srcH)
  const w = Math.round(srcW * scale)
  const h = Math.round(srcH * scale)
  return { x: Math.round((boxW - w) / 2), y: Math.round((boxH - h) / 2), w, h }
}

/** The edge colour from the top-left pixel (RGBA); mostly transparent → white. */
export function padColor(rgba: ArrayLike<number>): string {
  const [r, g, b, a] = [rgba[0] ?? 255, rgba[1] ?? 255, rgba[2] ?? 255, rgba[3] ?? 255]
  if (a < 128) return 'rgb(255, 255, 255)'
  return `rgb(${r}, ${g}, ${b})`
}

/** Browser only: one JPG per reader size, each under the target size. */
export async function prepareReaderScreens(file: File): Promise<Array<{ device: ReaderScreenDevice; blob: Blob }>> {
  const bitmap = await createImageBitmap(file)
  try {
    // The edge colour, read once from the original.
    const probe = document.createElement('canvas')
    probe.width = 1
    probe.height = 1
    const pctx = probe.getContext('2d')
    if (!pctx) throw new Error('canvas_unavailable')
    pctx.drawImage(bitmap, 0, 0, 1, 1, 0, 0, 1, 1)
    const fill = padColor(pctx.getImageData(0, 0, 1, 1).data)

    const out: Array<{ device: ReaderScreenDevice; blob: Blob }> = []
    for (const s of READER_SCREENS) {
      const canvas = document.createElement('canvas')
      canvas.width = s.width
      canvas.height = s.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('canvas_unavailable')
      ctx.fillStyle = fill
      ctx.fillRect(0, 0, s.width, s.height)
      const r = fitContain(bitmap.width, bitmap.height, s.width, s.height)
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap, r.x, r.y, r.w, r.h)
      let blob: Blob | null = null
      for (let q = 0.92; q >= 0.5; q -= 0.07) {
        blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', q))
        if (blob && blob.size <= READER_SCREEN_TARGET_BYTES) break
      }
      if (!blob || blob.size > READER_SCREEN_TARGET_BYTES) throw new Error('image_too_large')
      out.push({ device: s.device, blob })
    }
    return out
  } finally {
    bitmap.close()
  }
}
