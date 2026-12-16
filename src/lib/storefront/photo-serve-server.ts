import 'server-only'

/**
 * Stream one inventory photo out of the PRIVATE bucket, the original or a
 * JPEG `width` wide (never larger than the original). Shared by the two photo
 * routes (rule 69):
 *   /s/<slug>/img/<photo>                — a piece in the public catalog
 *   /s/<slug>/order/<token>/img/<photo>  — a piece ON that order (the token
 *                                          holder's view, also once sold)
 * Each route decides whether the photo may be shown and passes the storage
 * path and its own Cache-Control; this file only fetches, resizes and answers.
 * A storage or resize failure is 502 (passing, never cached as "gone"); a
 * missing file is 404.
 */

import { getSignedUrl, INVENTORY_PHOTOS_BUCKET } from '@/lib/supabase/storage'
import type { PhotoWidth } from './photo-width'

/** Storage that has not sent the photo by then: the request ends instead of hanging. */
const TIMEOUT_MS = 15_000

export const photoNotFound = () => new Response('not_found', { status: 404 })

export async function servePhoto(args: {
  storagePath: string
  width: PhotoWidth | null
  cacheControl: string
  /** For the server log: '[store.img]', '[order.img]'. */
  logTag: string
}): Promise<Response> {
  const url = await getSignedUrl({ bucket: INVENTORY_PHOTOS_BUCKET, path: args.storagePath, ttlSeconds: 60 })
  if (!url) return photoNotFound()
  let upstream: Response
  try {
    upstream = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (err) {
    // Storage did not answer (or not in time): a passing failure, not a
    // missing photo — nothing here may be cached as "gone".
    console.error(`${args.logTag} storage fetch failed`, err)
    return new Response('upstream_unavailable', { status: 502 })
  }
  if (!upstream.ok || !upstream.body) return photoNotFound()

  if (args.width) {
    try {
      // The same dynamic import src/lib/branding/logo-server.ts uses for the logo.
      const sharp = (await import('sharp')).default
      const input = Buffer.from(await upstream.arrayBuffer())
      const out = await sharp(input)
        .rotate()
        .resize({ width: args.width, height: args.width, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer()
      return new Response(new Uint8Array(out), {
        headers: {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(out.length),
          'Cache-Control': args.cacheControl,
          'X-Content-Type-Options': 'nosniff',
        },
      })
    } catch (err) {
      // A passing failure, never cached as "gone".
      console.error(`${args.logTag} resize failed`, err)
      return new Response('resize_failed', { status: 502 })
    }
  }

  return new Response(upstream.body, {
    headers: {
      'Content-Type': upstream.headers.get('content-type') ?? 'image/jpeg',
      ...(upstream.headers.get('content-length') ? { 'Content-Length': upstream.headers.get('content-length')! } : {}),
      'Cache-Control': args.cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
