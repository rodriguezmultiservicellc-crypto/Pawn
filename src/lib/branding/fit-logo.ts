import { LOGO_MAX_BYTES } from './logo'

/**
 * Shrink a logo in the browser before it is uploaded (Eddy, 2026-11-30: the
 * shop's logo was 1.6 MB, 1254 px square). A logo never prints bigger than
 * ~2 in, so 800 px on its long side is plenty. Stays a PNG (a clear
 * background stays clear); if even a smaller PNG is over the limit (a
 * photo-like logo), a JPEG on white. A file already small enough and no
 * bigger than 800 px is sent as it is.
 */
const SIDES = [800, 600, 400] as const

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

function draw(bitmap: ImageBitmap, side: number, background: string | null): HTMLCanvasElement {
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')!
  if (background) {
    ctx.fillStyle = background
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas
}

export async function fitLogoForUpload(file: File): Promise<File> {
  if (file.type !== 'image/png' && file.type !== 'image/jpeg') return file
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return file
  }
  try {
    if (file.size <= LOGO_MAX_BYTES && Math.max(bitmap.width, bitmap.height) <= SIDES[0]) return file
    const base = file.name.replace(/\.[^.]+$/, '') || 'logo'
    for (const side of SIDES) {
      const png = await canvasBlob(draw(bitmap, side, null), 'image/png')
      if (png && png.size <= LOGO_MAX_BYTES) return new File([png], `${base}.png`, { type: 'image/png' })
    }
    const jpg = await canvasBlob(draw(bitmap, SIDES[0], '#ffffff'), 'image/jpeg', 0.9)
    if (jpg && jpg.size <= LOGO_MAX_BYTES) return new File([jpg], `${base}.jpg`, { type: 'image/jpeg' })
    return file
  } finally {
    bitmap.close()
  }
}
